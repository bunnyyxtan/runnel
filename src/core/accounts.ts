import { USDT } from './checks.ts';
import { type Desk, inParallel, MAIN } from './desk.ts';
import type { Client, LedgerData } from './ledger.ts';
import { openMoves, saveMove } from './ledger.ts';
import { sum } from './money.ts';
import { isPayout, LOOK_BACK_MS, type MoveState, NOT_PAID, settle } from './moves.ts';
import type { QuoteRow } from './schema.ts';

const READS_AT_ONCE = 4;
const HOUR_MS = 3600_000;
/** The balance and the list may disagree for a moment. After this long, money that is missing is really missing. */
const STRAY_AFTER_MS = 10 * 60_000;
/** NEAR's list can be a little behind the balance, and another device may have moved the money on already. */
const LIST_LIFETIME_MS = 60_000;

/** One line in the history: money in from a client, or a payout. */
export interface Activity {
  readonly id: string;
  readonly type: 'in' | 'out';
  readonly at: number;
  readonly amount: bigint;
  readonly asset: string;
  readonly state: MoveState;
  readonly clientIndex?: number;
  readonly clientName?: string;
  readonly wallet?: string;
  readonly fee?: bigint;
  readonly txHash?: string;
}

const sameBalances = (a: ReadonlyMap<string, bigint>, b: ReadonlyMap<string, bigint>): boolean => a.size === b.size && [...a].every(([asset, amount]) => b.get(asset) === amount);

export const usdtOf = (desk: Pick<Desk, 'readings'>, index: number): bigint => desk.readings.get(index)?.balances.get(USDT) ?? 0n;

/** Reads the balances, and an account's list again when its balance has changed or the list is getting old. */
export async function readAccounts(desk: Desk, indexes = [MAIN, ...desk.ledger.data.clients.map((client) => client.index)]): Promise<void> {
  await inParallel(indexes, READS_AT_ONCE, async (index) => {
    const known = desk.readings.get(index);
    const balances = await desk.near.balances(index);
    const listedAt = desk.near.now();
    if (known && sameBalances(known.balances, balances) && listedAt - known.listedAt < LIST_LIFETIME_MS) return;
    // Older entries can no longer change, so only the first reading goes all the way back.
    const since = known ? known.listedAt - LOOK_BACK_MS : 0;
    const older = known?.rows.filter((row) => Date.parse(row.createdAt) < since) ?? [];
    desk.readings.set(index, { balances, rows: [...(await desk.near.quotes(index, since)), ...older], listedAt });
  });
}

/** Asks NEAR how the unfinished moves are doing. */
export async function followMoves(desk: Desk): Promise<void> {
  const open = openMoves(desk.ledger.data);
  for (const index of new Set(open.map((move) => move.index))) {
    const mine = open.filter((move) => move.index === index);
    const rows = await desk.near.quotes(index, Math.min(...mine.map((move) => move.sentAt)) - HOUR_MS);
    for (const move of mine) {
      const next = settle(move, rows.find((row) => row.depositAddress === move.id), desk.near.nearTime());
      if (next === move) continue;
      // First the figures, then the news. Otherwise moved money would be gone from the screen for a moment.
      await readAccounts(desk, [MAIN, index]);
      // A second look may have finished it meanwhile. What is finished stays finished.
      await desk.ledger.update((data) => (openMoves(data).some((item) => item.id === next.id) ? saveMove(next)(data) : data));
    }
  }
}

function arrivals(desk: Pick<Desk, 'readings'>, client: Client): Activity[] {
  const rows = desk.readings.get(client.index)?.rows ?? [];
  return rows
    .filter((row) => row.recipient === client.account && row.refundTo === client.inbox && row.status === 'SUCCESS')
    .map((row) => ({ id: row.depositAddress, type: 'in', at: Date.parse(row.createdAt), amount: row.amountOut, asset: row.originAsset, state: 'done', clientIndex: client.index, clientName: client.name }));
}

/**
 * USDT that NEAR lists as arrived, but that is neither in the client's private balance nor was moved on from there.
 * Always zero, unless a hacked server had the address made so that it delivers in public.
 */
export function strayedAt(desk: Desk, client: Client): bigint {
  const reading = desk.readings.get(client.index);
  if (!reading) return 0n;
  const isRecent = (row: QuoteRow): boolean => reading.listedAt - Date.parse(row.createdAt) < STRAY_AFTER_MS;
  const usdt = reading.rows.filter((row) => row.originAsset === USDT);
  const arrived = usdt.filter((row) => row.refundTo === client.inbox && row.status === 'SUCCESS' && !isRecent(row));
  const own = new Set(desk.ledger.data.moves.filter((move) => move.state === 'sent').map((move) => move.id));
  const movedOn = usdt.filter((row) => row.recipient === desk.mainAccount && (!NOT_PAID.includes(row.status) || isRecent(row) || own.has(row.depositAddress)));
  const missing = sum(arrived.map((row) => row.amountOut)) - sum(movedOn.map((row) => row.amountIn)) - usdtOf(desk, client.index);
  return missing > 0n ? missing : 0n;
}

function payouts(desk: Pick<Desk, 'readings' | 'mainAccount'>, data: LedgerData): Activity[] {
  const local = data.moves.filter((move) => move.kind === 'pay');
  const own = new Set(local.map((move) => move.id));
  const elsewhere = (desk.readings.get(MAIN)?.rows ?? []).filter((row) => row.status === 'SUCCESS' && isPayout(row, desk.mainAccount) && !own.has(row.depositAddress));
  return [
    ...local.map((move): Activity => ({ id: move.id, type: 'out', at: move.sentAt, amount: BigInt(move.amountOut), asset: USDT, state: move.state, wallet: move.to, fee: BigInt(move.amountIn) - BigInt(move.amountOut), ...(move.txHash ? { txHash: move.txHash } : {}) })),
    ...elsewhere.map((row): Activity => ({ id: row.depositAddress, type: 'out', at: Date.parse(row.createdAt), amount: row.amountOut, asset: USDT, state: 'done', wallet: row.recipient, fee: row.amountIn - row.amountOut, ...(row.txHashes[0] ? { txHash: row.txHashes[0] } : {}) })),
  ];
}

/** Newest first. */
export function activityOf(desk: Pick<Desk, 'readings' | 'ledger' | 'mainAccount'>): Activity[] {
  const { data } = desk.ledger;
  return [...data.clients.flatMap((client) => arrivals(desk, client)), ...payouts(desk, data)].sort((a, b) => b.at - a.at);
}
