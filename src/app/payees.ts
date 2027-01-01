import type { Snapshot } from '../core/service.ts';
import { sameAddress } from '../core/wallet-address.ts';

/** Somebody the owner pays: a saved wallet, or one that this browser has paid and that has no name yet. */
export interface Payee {
  /** Names the payee in links, so that no link ever carries an address. */
  readonly id: string;
  readonly wallet: string;
  readonly name?: string;
  readonly usedAt: number;
  readonly paidAt?: number;
  /** The first payment to it. */
  readonly paymentId?: string;
  /** Only its payments lead to it any more. */
  readonly isRemoved?: boolean;
}

/** The saved ones, the newest first, then those without a name. Paying does not change the order of the names. */
export function payeesOf({ wallets, paidWallets }: Pick<Snapshot, 'wallets' | 'paidWallets'>): Payee[] {
  const saved = wallets.map(({ id, name, wallet, since }): Payee => {
    const paid = paidWallets.find((one) => sameAddress(one.wallet, wallet));
    return { id, name, wallet: paid?.wallet ?? wallet, usedAt: Math.max(since, paid?.at ?? 0), ...(paid && { paidAt: paid.at, paymentId: paid.id }) };
  });
  const others = paidWallets.filter(({ wallet }) => !wallets.some((one) => sameAddress(one.wallet, wallet)));
  return [...saved, ...others.map(({ id, wallet, at, isRemoved }): Payee => ({ id, wallet, usedAt: at, paidAt: at, paymentId: id, isRemoved }))];
}
/** What the pages show. */
export const listedPayees = (snapshot: Snapshot): Payee[] => payeesOf(snapshot).filter((payee) => !payee.isRemoved);

/** A link names a payee, or a payment to it from before it had a name. */
export const findPayee = (payees: readonly Payee[], id: string | undefined): Payee | undefined => payees.find((payee) => id !== undefined && (payee.id === id || payee.paymentId === id));

/** The name the owner gave to this address, if there is one. */
export const nameOf = (wallets: Snapshot['wallets'], address: string | undefined): string | undefined =>
  address === undefined ? undefined : wallets.find(({ wallet }) => sameAddress(wallet, address))?.name;
