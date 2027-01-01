import { type Activity, activityOf } from './accounts.ts';
import { MAX_FEE, type Terms, USDT } from './checks.ts';
import { type Desk, MAIN, ServiceError } from './desk.ts';
import { openMoves, ownQuotes, paidWallets, saveMove } from './ledger.ts';
import { UNIT } from './money.ts';
import { findElsewhere, LOOK_BACK_MS, type Move, send } from './moves.ts';
import type { QuoteAsk } from './near.ts';
import { sendAgain } from './resend.ts';
import type { Sealed } from './vault.ts';
import { sameAddress } from './wallet-address.ts';
import { checkIn } from './wallets.ts';

const FEE_TOLERANCE = UNIT / 100n;
const PREVIEW_LIFETIME_MS = 10 * 60_000;
const SAME_AMOUNT = UNIT / 50n;
const WEEK_MS = 7 * 24 * 3600_000;
/** Only those of the last days matter, because older ones cannot be paid any more. */
const ASKED_KEPT = 100;

/** What somebody watching the blockchain could guess from this payout. */
export type Hint = { kind: 'same_amount'; clientName: string; amount: bigint } | { kind: 'paid_before' };

export interface Preview {
  /** The only thing "pay" accepts. The figures below are for reading, changing them changes nothing. */
  readonly id: string;
  readonly wallet: string;
  /** The wallet was typed without capitals, so a typo could not be detected. */
  readonly unchecked: boolean;
  /** "Send everything": the fee comes out of it, so what arrives can differ by up to 0.01 from `receives`. Otherwise `receives` is exact. */
  readonly all: boolean;
  readonly receives: bigint;
  readonly fee: bigint;
  readonly total: bigint;
  readonly newWallet: boolean;
  readonly hints: readonly Hint[];
}
export interface Consent {
  password?: string;
  /** The user was told that the same payment may already be on its way from another device. */
  payAnyway?: boolean;
}

function hintsFor(activity: readonly Activity[], amount: bigint, isKnown: boolean, now: number): Hint[] {
  const close = (a: bigint, b: bigint): boolean => (a > b ? a - b : b - a) <= SAME_AMOUNT;
  const twin = activity.find((item) => item.type === 'in' && item.asset === USDT && now - item.at < WEEK_MS && close(item.amount, amount));
  return [...(twin ? [{ kind: 'same_amount', clientName: twin.clientName!, amount: twin.amount } as const] : []), ...(isKnown ? [{ kind: 'paid_before' } as const] : [])];
}

/** Payouts in two steps: a preview with real figures, and the payment itself, which can only use a preview made here. */
export function createPayouts(desk: Desk, vault: () => Promise<Sealed | null>) {
  const issued = new Map<string, { preview: Preview; terms: Terms; ask: QuoteAsk; madeAt: number }>();
  const hasOpenPayout = (): boolean => openMoves(desk.ledger.data, 'pay').length > 0;

  return {
    async preview(input: string, amount: bigint | 'all'): Promise<Preview> {
      if (hasOpenPayout()) throw new ServiceError('payout_open');
      const activity = activityOf(desk);
      const checked = checkIn(desk.ledger.data, input);
      if (!checked.ok) throw new ServiceError('wallet_refused');
      const { wallet, unchecked } = checked;

      const balance = (await desk.near.balances(MAIN)).get(USDT) ?? 0n;
      const wanted = amount === 'all' ? balance : amount;
      if (wanted <= 0n || wanted > balance) throw new ServiceError('not_enough');
      const ask: QuoteAsk & { kind: 'pay' } = { kind: 'pay', from: desk.mainAccount, wallet, amount: wanted.toString(), exact: amount === 'all' ? 'send' : 'receive', preview: true };
      const quote = await desk.near.askQuote(MAIN, ask);
      // These figures come from our server. They are only shown here: before signing, NEAR's own figures must match them.
      const receives = amount === 'all' ? BigInt(quote.amountOut) : wanted;
      const total = amount === 'all' ? wanted : BigInt(quote.amountIn);
      const fee = total - receives;
      if (fee < 0n || fee + FEE_TOLERANCE > MAX_FEE) throw new ServiceError('fee_too_high');
      if (total > balance) throw new ServiceError('not_enough');

      // Paid by this browser. That a wallet has a name says nothing about it.
      const isKnown = paidWallets(desk.ledger.data).some((paid) => sameAddress(paid.wallet, wallet));
      const terms: Terms = { kind: 'pay', from: desk.mainAccount, to: wallet, asset: USDT, ...(amount === 'all' ? { maxIn: total, minOut: receives - FEE_TOLERANCE } : { maxIn: total + FEE_TOLERANCE, minOut: receives }) };
      const preview: Preview = { id: crypto.randomUUID(), wallet, unchecked, all: amount === 'all', receives, fee, total, newWallet: !isKnown, hints: hintsFor(activity, receives, isKnown, desk.near.now()) };
      issued.clear();
      issued.set(preview.id, { preview, terms, ask: { ...ask, preview: false }, madeAt: desk.near.now() });
      return { ...preview };
    },

    async pay(id: string, { password, payAnyway }: Consent): Promise<Move> {
      const plan = issued.get(id);
      if (!plan || desk.near.now() - plan.madeAt > PREVIEW_LIFETIME_MS) throw new ServiceError(hasOpenPayout() ? 'payout_open' : 'preview_old');
      const { preview } = plan;
      if (preview.newWallet) {
        if (!password) throw new ServiceError('password_needed');
        const sealed = await vault();
        if (!sealed || !(await desk.signer.isPassword(password, sealed))) throw new ServiceError('password_wrong');
      }
      return desk.exclusive(async () => {
        if (hasOpenPayout()) throw new ServiceError('payout_open');
        if (!issued.has(id)) throw new ServiceError('preview_old');
        const rows = await desk.near.quotes(MAIN, desk.near.now() - LOOK_BACK_MS);
        const elsewhere = findElsewhere(rows, ownQuotes(desk.ledger.data), desk.mainAccount, preview.wallet, preview.receives);
        if (elsewhere.running) throw new ServiceError('payout_running_elsewhere');
        if (elsewhere.possible && !payAnyway) throw new ServiceError('maybe_paid_elsewhere');
        issued.delete(id);
        const near = {
          ...desk.near,
          async askQuote(index: number, ask: QuoteAsk) {
            const quote = await desk.near.askQuote(index, ask);
            // Only a quote that is really new counts as ours. A hacked server could name somebody else's.
            const { depositAddress } = quote;
            if (depositAddress && !rows.some((row) => row.depositAddress === depositAddress)) await desk.ledger.update((data) => ({ ...data, asked: [depositAddress, ...data.asked].slice(0, ASKED_KEPT) }));
            return quote;
          },
        };
        return send({ near, signer: desk.signer, save: (move) => desk.ledger.update(saveMove(move)) }, MAIN, plan.terms, plan.ask);
      });
    },

    /** Only when the owner asks for it: they may have paid in another way meanwhile. */
    async retry(): Promise<void> {
      const [open] = openMoves(desk.ledger.data, 'pay');
      if (open) await sendAgain(desk, open.id);
    },
  };
}
