import * as v from 'valibot';
import { UNIT } from './money.ts';
import { Instruction, type QuoteRow } from './schema.ts';

export const USDT = 'nep141:bnb-0x55d398326f99059ff775485246999027b3197955.omdep.near';
/** The private-side treasury that holds confidential balances. Pinned: another one means other money. */
export const TREASURY = '51e8f94d77b5e90dc9852ca6113771e11e8382ce69473a75e313e41665de7cbe';
/** Sign-ins name "intents.near", private transfers name "intents.far". Both spellings are correct. */
const TRANSFER_CONTRACT = 'intents.far';
/** The most a payout may cost. The usual network fee is 0.01. */
export const MAX_FEE = UNIT / 10n;
/** Leaving NEAR for BNB Chain always costs something. A payout without a fee would never reach the wallet. */
const MIN_FEE = UNIT / 1000n;
/** Our quotes live 15 minutes. A much shorter one would run out on the way and come back by a route we did not choose. */
export const MIN_QUOTE_LIFE_MS = 5 * 60_000;
const MAX_LIFETIME_MS = 4 * 24 * 3600_000;

/** What the user agreed to. Fixed when they confirm, never changed afterwards. */
export interface Terms {
  readonly kind: 'collect' | 'pay';
  readonly from: string;
  /** Own main account for a collect, a wallet on BNB Chain for a payout. */
  readonly to: string;
  readonly asset: string;
  readonly maxIn: bigint;
  readonly minOut: bigint;
}

export type CheckCode =
  | 'recipient' | 'delivery' | 'refund' | 'coin' | 'amount' | 'fee' | 'status' | 'privacy' | 'address'
  | 'shape' | 'ambiguous' | 'contract' | 'signer' | 'receiver' | 'deadline';

export class CheckError extends Error {
  readonly code: CheckCode;
  constructor(code: CheckCode) {
    super(`refused to sign: ${code}`);
    this.name = 'CheckError';
    this.code = code;
  }
}

const must = (holds: boolean, code: CheckCode): void => {
  if (!holds) throw new CheckError(code);
};

/** Compares what the user agreed to with what NEAR itself says it will do for this quote. */
export function checkQuote(terms: Terms, row: QuoteRow, now: number): void {
  must(terms.maxIn - terms.minOut <= (terms.kind === 'pay' ? MAX_FEE : 0n), 'fee');
  must(row.appFees.length === 0, 'fee');
  must(/^[0-9a-f]{64}$/.test(row.depositAddress) && ![terms.from, terms.to].includes(row.depositAddress), 'address');
  // Letter by letter, capitals included: in small letters the same text is the name of a NEAR account, not of a wallet.
  must(row.recipient === terms.to, 'recipient');
  must(terms.kind !== 'pay' || row.amountIn - row.amountOut >= MIN_FEE, 'delivery');
  must(row.refundTo === terms.from, 'refund');
  must(row.originAsset === terms.asset && row.destinationAsset === terms.asset, 'coin');
  must(row.amountIn > 0n && row.amountIn <= terms.maxIn && row.amountOut >= terms.minOut, 'amount');
  must(row.status === 'PENDING_DEPOSIT', 'status');
  must(row.confidentiality === 'basic', 'privacy');
  must(Date.parse(row.requestDeadline ?? '') >= now + MIN_QUOTE_LIFE_MS, 'deadline');
}

function readInstruction(text: string): v.InferOutput<typeof Instruction> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new CheckError('shape');
  }
  // A repeated key or an escape could mean one thing here and another thing at NEAR.
  must(JSON.stringify(parsed) === text, 'ambiguous');
  const result = v.safeParse(Instruction, parsed);
  if (!result.success) throw new CheckError('shape');
  return result.output;
}

/** Allows exactly one thing: move this quote's amount of this coin to this quote's address. Returns the deadline in ms. */
export function checkInstruction(row: QuoteRow, text: string, now: number): number {
  const message = readInstruction(text);
  must(message.verifying_contract === TRANSFER_CONTRACT, 'contract');
  must(message.signer_id === row.refundTo, 'signer');
  const [transfer] = message.intents;
  must(transfer.receiver_id === row.depositAddress, 'receiver');
  const tokens = Object.entries(transfer.tokens);
  must(tokens.length === 1 && tokens[0]![0] === `imt:${TREASURY}:${row.originAsset}`, 'coin');
  must(tokens[0]![1] === row.amountIn.toString(), 'amount');
  const deadline = Date.parse(message.deadline);
  must(deadline > now && deadline <= now + MAX_LIFETIME_MS, 'deadline');
  return deadline;
}
