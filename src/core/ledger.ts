import { ServiceError } from './desk.ts';
import type { Move } from './moves.ts';
import type { Signer } from './signer.ts';
import type { Sealed } from './vault.ts';

export type StoreKey = 'vault' | 'data';
/** Two sealed records on this device. `put` resolves only when the record is on disk. */
export interface Store {
  get(key: StoreKey): Promise<Sealed | null>;
  put(key: StoreKey, value: Sealed): Promise<void>;
  clear(): Promise<void>;
}

export interface Client {
  readonly index: number;
  readonly account: string;
  readonly name: string;
  readonly address: string;
  /** NEAR's internal name of the address. Arrived payments refer to it. */
  readonly inbox: string;
  readonly since: string;
  /** Put aside by the owner. Only the lists change: the address, the collecting and every check stay as they are. */
  readonly archived?: boolean;
}
/** A wallet the owner pays, under a name of their own. It is only a name: `paidWallets` alone decides whether a payment needs the password. */
export interface SavedWallet {
  readonly id: string;
  readonly name: string;
  /** Without capitals if it was typed without them, because then nobody could check it for typing mistakes. */
  readonly wallet: string;
  readonly since: number;
}
export interface LedgerData {
  readonly version: 1;
  readonly wordsChecked: boolean;
  /** Restored from words, and not every account has been looked up yet. */
  readonly searchNeeded: boolean;
  /** An account number this device has claimed but not finished. Tells our own half-made client from one made elsewhere. */
  readonly reserved: number | null;
  /** Account numbers whose address was not made the way we ask for. They are never used. */
  readonly skipped: readonly number[];
  readonly gatheringStopped: boolean;
  /** Set while gathered money still has to prove that it arrived privately: the time, the main balance and the newest move when it began. */
  readonly proof: { readonly since: number; readonly mainBefore: string; readonly lastMove: string | null } | null;
  readonly clients: readonly Client[];
  /** The newest first. */
  readonly wallets: readonly SavedWallet[];
  /** The payments to wallets that the owner took off the list afterwards. The wallets stay known as paid. */
  readonly removed: readonly string[];
  readonly moves: readonly Move[];
  /** Payout quotes this device asked for. One that is not among the moves was never sent, so it is no reason for a warning. */
  readonly asked: readonly string[];
}

const EMPTY: LedgerData = { version: 1, wordsChecked: false, searchNeeded: false, reserved: null, skipped: [], gatheringStopped: false, proof: null, clients: [], wallets: [], removed: [], moves: [], asked: [] };

export interface Ledger {
  readonly data: LedgerData;
  /** Applies a change and writes it to disk. If writing fails, nothing has changed. */
  update(change: (data: LedgerData) => LedgerData): Promise<void>;
  /** Waits for the last write and refuses every later one, so that two open ledgers can never overwrite each other. */
  close(): Promise<void>;
}

export async function openLedger(signer: Signer, store: Store, start: Partial<LedgerData> | 'saved', changed: () => void): Promise<Ledger> {
  let data: LedgerData;
  let queue: Promise<unknown> = Promise.resolve();
  let closed = false;

  async function write(next: LedgerData): Promise<void> {
    await store.put('data', await signer.sealData(JSON.stringify(next)));
    data = next;
    changed();
  }
  if (start === 'saved') {
    const sealed = await store.get('data');
    const text = sealed && (await signer.openData(sealed));
    // Lost or unreadable, but the words are fine: look the clients up on NEAR again.
    data = text ? { ...EMPTY, ...(JSON.parse(text) as Partial<LedgerData>) } : { ...EMPTY, searchNeeded: true };
  } else {
    data = { ...EMPTY, ...start };
    await write(data);
  }
  return {
    get data() {
      return data;
    },
    update(change) {
      if (closed) return Promise.reject(new ServiceError('locked'));
      const next = queue.then(() => write(change(data)));
      queue = next.catch(() => undefined);
      return next;
    },
    async close() {
      closed = true;
      await queue;
    },
  };
}

/** Moves that were handed to NEAR and are not finished. */
export const openMoves = (data: LedgerData, kind?: Move['kind']): Move[] => data.moves.filter((move) => move.state === 'sent' && (!kind || move.kind === kind));

export interface PaidWallet {
  wallet: string;
  at: number;
  /** The first payment to it, so it never changes. */
  id: string;
  /** Taken off the list by the owner, and not paid again since. */
  isRemoved: boolean;
}
/**
 * Wallets that got a finished payment from this browser, the latest first. NEAR's list may name more, but a hacked server
 * could have put them there, and a wallet on this list is paid without the password.
 */
export function paidWallets(data: LedgerData): PaidWallet[] {
  const paid = data.moves.filter((move) => move.kind === 'pay' && move.state === 'done');
  return paid.filter((move, i) => paid.findIndex((other) => other.to === move.to) === i).map((move) => ({ wallet: move.to, at: move.sentAt, id: paid.findLast((other) => other.to === move.to)!.id, isRemoved: data.removed.includes(move.id) }));
}

export const saveMove = (move: Move) => (data: LedgerData): LedgerData => ({
  ...data,
  moves: data.moves.some((item) => item.id === move.id) ? data.moves.map((item) => (item.id === move.id ? move : item)) : [move, ...data.moves],
});

/** Everything on NEAR's list that this device made itself, sent or not. */
export const ownQuotes = (data: LedgerData): Set<string> => new Set([...data.asked, ...data.moves.map((move) => move.id)]);
