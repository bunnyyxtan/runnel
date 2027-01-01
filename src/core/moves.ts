import { MIN_QUOTE_LIFE_MS, type Terms, USDT } from './checks.ts';
import type { Near, QuoteAsk } from './near.ts';
import type { QuoteRow } from './schema.ts';
import type { SignedText, Signer } from './signer.ts';

/**
 * sent      saved, then handed to NEAR once. It may or may not have arrived: only NEAR's list decides.
 * done      the money arrived. returned: NEAR gave it back. failed: NEAR says it did not work.
 * expired   the signed instruction can no longer be used and the money never left.
 */
export type MoveState = 'sent' | 'done' | 'returned' | 'failed' | 'expired';

export interface Move {
  /** NEAR's one-time address for this move. Unique, so it is also the name of the move. */
  readonly id: string;
  readonly kind: Terms['kind'];
  readonly index: number;
  readonly from: string;
  readonly to: string;
  readonly amountIn: string;
  readonly amountOut: string;
  readonly signed: SignedText;
  /** The end of the signed instruction itself, not of the quote. */
  readonly deadline: number;
  readonly sentAt: number;
  /** After this NEAR gives late money back instead of paying it out. */
  readonly quoteEnds?: number;
  /** NEAR's list has shown that it is working on it. */
  readonly started?: true;
  /** When the same signed text was last sent again. */
  readonly triedAt?: number;
  readonly state: MoveState;
  readonly txHash?: string;
}

const EXPIRY_MARGIN_MS = 10 * 60_000;
/** How long a paid out move waits for its entry on the blockchain before it is finished without one. */
const ENTRY_PATIENCE_MS = 10 * 60_000;
/** How long NEAR gets to pick up a move before it counts as lost, after the first try and after every further one. */
const PICK_UP_MS = 30_000;
/** What our server asks for. A longer time in the quote is not used, and a payout made that long before ours can no longer be waiting to be sent again. */
const QUOTE_LIFE_MS = 15 * 60_000;
/** A signed instruction lives about 3 days. Anything older cannot be paid any more. */
export const LOOK_BACK_MS = 4 * 24 * 3600_000;
const FINAL = { SUCCESS: 'done', REFUNDED: 'returned', FAILED: 'failed' } as const;
/** Rows with these words have not cost the account anything. */
export const NOT_PAID: readonly string[] = ['PENDING_DEPOSIT', 'REFUNDED'];
const isFinal = (status: string): status is keyof typeof FINAL => Object.hasOwn(FINAL, status);

/** The next state of a move. Anything unknown, missing or new counts as unfinished, never as failed. */
export function settle(move: Move, row: QuoteRow | undefined, nearTime: number | null): Move {
  if (move.state !== 'sent' || !row || row.depositAddress !== move.id) return move;
  const underWay: Move = move.started ? move : { ...move, started: true };
  if (isFinal(row.status)) {
    const txHash = row.txHashes[0];
    if (move.kind === 'pay' && row.status === 'SUCCESS' && !txHash && !(nearTime !== null && nearTime > move.sentAt + ENTRY_PATIENCE_MS)) return underWay;
    return { ...move, state: FINAL[row.status], amountOut: row.amountOut.toString(), ...(txHash ? { txHash } : {}) };
  }
  if (row.status !== 'PENDING_DEPOSIT') return underWay;
  const dead = nearTime !== null && nearTime > move.deadline + EXPIRY_MARGIN_MS;
  return dead ? { ...move, state: 'expired' } : move;
}

/** Just sent, or just sent again. */
export const isResting = (move: Move, time: number): boolean => time < (move.triedAt ?? move.sentAt) + PICK_UP_MS;
/** There is still time to send the same text again. Later the money would come back instead of being paid out. */
export const isInTime = (move: Move, nearTime: number | null): boolean => nearTime !== null && move.quoteEnds !== undefined && nearTime < Math.min(move.quoteEnds, move.sentAt + QUOTE_LIFE_MS) - MIN_QUOTE_LIFE_MS;

/**
 * Where an open move stands.
 * fresh     just sent, NEAR may need a moment.      started  NEAR is working on it.
 * lost      not picked up, and it can be sent again. late     not picked up, and too late to send it again.
 */
export type Stage = 'fresh' | 'started' | 'lost' | 'late';
export function stageOf(move: Move, nearTime: number | null): Stage {
  if (move.started) return 'started';
  if (nearTime === null || isResting(move, nearTime)) return 'fresh';
  return isInTime(move, nearTime) ? 'lost' : 'late';
}
export const isLost = (move: Move, nearTime: number | null): boolean => move.state === 'sent' && stageOf(move, nearTime) === 'lost';

/** A row of the main account's list that is a payout to a wallet. */
export const isPayout = (row: QuoteRow, account: string): boolean => row.refundTo === account && row.originAsset === USDT && row.recipient.startsWith('0x');

export interface Elsewhere {
  /** NEAR is working on a payout right now. */
  readonly running: boolean;
  /** A payout this device knows nothing about that could still go through. */
  readonly possible: QuoteRow | undefined;
}

/** Looks for payouts of the same account that were started on another device, or before this browser lost its data. */
export function findElsewhere(rows: readonly QuoteRow[], mine: ReadonlySet<string>, account: string, wallet: string, amount: bigint): Elsewhere {
  const payouts = rows.filter((row) => isPayout(row, account) && !isFinal(row.status) && !mine.has(row.depositAddress));
  const open = payouts.filter((row) => row.status === 'PENDING_DEPOSIT');
  return {
    running: open.length < payouts.length,
    possible: open.find((row) => row.recipient.toLowerCase() === wallet.toLowerCase() || row.amountOut === amount),
  };
}

/**
 * The same wallet or the same amount, from another device, around the same time or later. Sending ours again could pay one bill twice.
 * One that is still waiting counts too: that device may be sending it at this moment.
 */
export function hasRival(rows: readonly QuoteRow[], mine: ReadonlySet<string>, account: string, ours: QuoteRow): boolean {
  const since = Date.parse(ours.createdAt) - QUOTE_LIFE_MS;
  const foreign = rows.filter((row) => isPayout(row, account) && !mine.has(row.depositAddress) && row.status !== 'REFUNDED' && Date.parse(row.createdAt) >= since);
  return foreign.some((row) => row.recipient.toLowerCase() === ours.recipient.toLowerCase() || row.amountOut === ours.amountOut);
}

export interface SendTools {
  near: Pick<Near, 'askQuote' | 'findQuote' | 'instruction' | 'submit' | 'now'>;
  signer: Pick<Signer, 'signTransfer'>;
  /** Must have reached the disk before it resolves. */
  save: (move: Move) => Promise<void>;
}

/** Quote, compare with NEAR's own record, check and sign, save, and only then send. */
export async function send({ near, signer, save }: SendTools, index: number, terms: Terms, ask: QuoteAsk): Promise<Move> {
  const { depositAddress } = await near.askQuote(index, ask);
  const row = await near.findQuote(index, depositAddress ?? '');
  const text = await near.instruction(terms.from, row.depositAddress);
  const { signed, deadline } = await signer.signTransfer(index, terms, row, text, near.now());
  const move: Move = {
    id: row.depositAddress, kind: terms.kind, index, from: terms.from, to: terms.to,
    amountIn: row.amountIn.toString(), amountOut: row.amountOut.toString(),
    signed, deadline, sentAt: near.now(), quoteEnds: Date.parse(row.requestDeadline ?? ''), state: 'sent',
  };
  await save(move);
  await near.submit(signed);
  return move;
}
