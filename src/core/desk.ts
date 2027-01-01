import type { Ledger } from './ledger.ts';
import type { Near } from './near.ts';
import type { QuoteRow } from './schema.ts';
import type { Signer } from './signer.ts';

/** Account 0 holds the money that is ready to pay out. Clients are accounts 1, 2, 3 and so on. */
export const MAIN = 0;

export type ServiceProblem =
  | 'locked' | 'account_exists' | 'already_open' | 'other_account' | 'password_weak' | 'money_moving' | 'words_not_checked' | 'search_needed' | 'name_empty' | 'name_taken' | 'password_needed' | 'password_wrong'
  | 'wallet_refused' | 'wallet_saved' | 'not_enough' | 'fee_too_high' | 'preview_old' | 'payout_open' | 'payout_running_elsewhere' | 'maybe_paid_elsewhere'
  | 'paid_elsewhere' | 'retry_closed' | 'retry_uncovered';
export class ServiceError extends Error {
  readonly code: ServiceProblem;
  constructor(code: ServiceProblem) {
    super(code);
    this.name = 'ServiceError';
    this.code = code;
  }
}

/** What NEAR last told us about one account. */
export interface Reading {
  readonly balances: ReadonlyMap<string, bigint>;
  readonly rows: readonly QuoteRow[];
  readonly listedAt: number;
}

/** Everything that exists only while the app is unlocked. */
export interface Desk {
  readonly signer: Signer;
  readonly near: Near;
  readonly ledger: Ledger;
  readonly mainAccount: string;
  readonly readings: Map<number, Reading>;
  readonly sleep: (ms: number) => Promise<void>;
  /** Runs one money step at a time. */
  readonly exclusive: <T>(step: () => Promise<T>) => Promise<T>;
}

export function createExclusive(): Desk['exclusive'] {
  let last: Promise<unknown> = Promise.resolve();
  return (step) => {
    const next = last.then(step);
    last = next.catch(() => undefined);
    return next;
  };
}

/** Runs the work for all items, a few at a time, and fails if one of them failed. */
export async function inParallel<T>(items: readonly T[], width: number, work: (item: T) => Promise<void>): Promise<void> {
  const waiting = [...items];
  const errors: unknown[] = [];
  const lane = async (): Promise<void> => {
    for (let item = waiting.shift(); item !== undefined; item = waiting.shift()) await work(item).catch((error: unknown) => errors.push(error));
  };
  await Promise.all(Array.from({ length: width }, lane));
  if (errors.length > 0) throw errors[0];
}
