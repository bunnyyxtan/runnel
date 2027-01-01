import { followMoves, readAccounts, usdtOf } from './accounts.ts';
import { USDT } from './checks.ts';
import { type Desk, MAIN } from './desk.ts';
import { type Client, openMoves, saveMove } from './ledger.ts';
import { sum, UNIT } from './money.ts';
import { isPayout, type Move, NOT_PAID, send } from './moves.ts';
import { resendGathered } from './resend.ts';

const MINIMUM = UNIT / 100n;
const CHECK_EVERY_MS = 3000;
/** How long one round waits for a transfer. After that the next round goes on waiting, and the screen stays fresh in between. */
const TRANSFER_PATIENCE_MS = 15_000;
/** How long a finished transfer may take to show up in the main balance. */
const PROOF_PATIENCE_MS = 60_000;
const RETRY_AFTER_MS = [60_000, 5 * 60_000, 15 * 60_000];

/** Moves the clients' money into the main balance, one client at a time. It stays inside the owner's own accounts. */
export function createGatherer(desk: Desk) {
  const failures = new Map<number, { count: number; retryAt: number }>();

  const isPaying = (): boolean => openMoves(desk.ledger.data, 'pay').length > 0;
  const mainBalance = async (): Promise<bigint> => (await desk.near.balances(MAIN)).get(USDT) ?? 0n;

  /** Every move since the proof began. Moves are kept newest first. */
  function movesSinceProof(): readonly Move[] {
    const { moves, proof } = desk.ledger.data;
    const last = moves.findIndex((move) => move.id === proof?.lastMove);
    return last === -1 ? moves : moves.slice(0, last);
  }

  /** What other devices of the same owner paid out meanwhile, taken from NEAR's own list. */
  async function spentElsewhere(since: number): Promise<bigint> {
    const own = new Set(desk.ledger.data.moves.map((move) => move.id));
    const rows = await desk.near.quotes(MAIN, since);
    return sum(rows.filter((row) => isPayout(row, desk.mainAccount) && !NOT_PAID.includes(row.status) && !own.has(row.depositAddress)).map((row) => row.amountIn));
  }

  /**
   * A hacked quote server could make a private move public without NEAR's list showing it.
   * The proof is the private balance: it has to hold everything that was gathered, or gathering stops.
   * The figures are kept on disk, so locking or closing the app only pauses the proof.
   */
  async function hasArrivedPrivately(): Promise<boolean> {
    const { since, mainBefore } = desk.ledger.data.proof!;
    const finished = movesSinceProof().filter((move) => move.state === 'done');
    const gathered = sum(finished.filter((move) => move.kind === 'collect').map((move) => move.amountOut));
    const spent = sum(finished.filter((move) => move.kind === 'pay').map((move) => move.amountIn));
    const missing = BigInt(mainBefore) + gathered - spent - (await mainBalance());
    return missing <= 0n || missing <= (await spentElsewhere(since));
  }

  /** True when the last transfer has arrived privately and gathering may go on with the next client. */
  async function watch(isWanted: () => boolean): Promise<boolean> {
    let [waited, unproven] = [0, 0];
    while (waited < TRANSFER_PATIENCE_MS && unproven < PROOF_PATIENCE_MS) {
      await desk.sleep(CHECK_EVERY_MS);
      if (!isWanted() || isPaying()) return false;
      await followMoves(desk);
      if (openMoves(desk.ledger.data).length > 0) {
        waited += CHECK_EVERY_MS;
        continue;
      }
      if (await hasArrivedPrivately()) {
        await readAccounts(desk, [...new Set([MAIN, ...movesSinceProof().map((move) => move.index)])]);
        await desk.ledger.update((data) => ({ ...data, proof: null }));
        return true;
      }
      unproven += CHECK_EVERY_MS;
    }
    if (unproven >= PROOF_PATIENCE_MS) await desk.ledger.update((data) => ({ ...data, gatheringStopped: true }));
    return false;
  }

  async function gatherFrom(client: Client): Promise<void> {
    const amount = (await desk.near.balances(client.index)).get(USDT) ?? 0n;
    if (amount < MINIMUM) return;
    const mainBefore = (await mainBalance()).toString();
    if (isPaying()) return;
    await desk.ledger.update((data) => ({ ...data, proof: data.proof ?? { since: desk.near.now(), mainBefore, lastMove: data.moves[0]?.id ?? null } }));
    const terms = { kind: 'collect', from: client.account, to: desk.mainAccount, asset: USDT, maxIn: amount, minOut: amount } as const;
    await send({ near: desk.near, signer: desk.signer, save: (move) => desk.ledger.update(saveMove(move)) }, client.index, terms, { kind: 'collect', from: client.account, to: desk.mainAccount, amount: amount.toString() });
  }

  return {
    /** The last attempt for at least one client did not work. It is tried again later. */
    isDelayed: (): boolean => failures.size > 0,
    async run(isWanted: () => boolean): Promise<void> {
      // While a payout is on its way the main balance moves for two reasons, and the proof would mean nothing.
      const mayGather = (): boolean => !desk.ledger.data.gatheringStopped && isWanted() && !isPaying();
      if (isWanted()) await resendGathered(desk);
      if (!mayGather() || (desk.ledger.data.proof && !(await watch(isWanted)))) return;
      for (const client of desk.ledger.data.clients) {
        if (!mayGather()) return;
        if (usdtOf(desk, client.index) < MINIMUM || openMoves(desk.ledger.data).some((move) => move.index === client.index)) continue;
        const failed = failures.get(client.index);
        if (failed && desk.near.now() < failed.retryAt) continue;
        try {
          await desk.exclusive(() => gatherFrom(client));
          failures.delete(client.index);
        } catch {
          const count = (failed?.count ?? 0) + 1;
          failures.set(client.index, { count, retryAt: desk.near.now() + (RETRY_AFTER_MS[count - 1] ?? RETRY_AFTER_MS.at(-1)!) });
          continue;
        }
        if (desk.ledger.data.proof && !(await watch(isWanted))) return;
      }
    },
  };
}
