import { cleanName } from './clients.ts';
import { type Desk, ServiceError } from './desk.ts';
import { type LedgerData, paidWallets, type SavedWallet } from './ledger.ts';
import { checkWallet, sameAddress, type WalletCheck } from './wallet-address.ts';

interface Lists {
  readonly clients: readonly { address: string }[];
  readonly paidWallets: readonly { wallet: string }[];
  readonly wallets: readonly { wallet: string }[];
}

/** The check of an address against everything this account knows. The screens and the payment itself ask the same question. */
export const checkFor = ({ clients, paidWallets, wallets }: Lists, input: string): WalletCheck =>
  checkWallet(input, { own: clients.map(({ address }) => address), known: paidWallets.map(({ wallet }) => wallet), saved: wallets.map(({ wallet }) => wallet) });

export const checkIn = (data: LedgerData, input: string): WalletCheck => checkFor({ ...data, paidWallets: paidWallets(data) }, input);

/** Gives a name to a wallet. The checks run while no other change can, so that nothing is ever there twice. */
export async function saveWallet({ ledger, near }: Desk, input: { name: string; wallet: string }): Promise<SavedWallet> {
  const saved = Promise.withResolvers<SavedWallet>();
  await ledger.update((data) => {
    const check = checkIn(data, input.wallet);
    if (!check.ok) throw new ServiceError('wallet_refused');
    if (data.wallets.some(({ wallet }) => sameAddress(wallet, check.wallet))) throw new ServiceError('wallet_saved');
    const wallet = check.unchecked ? check.wallet.toLowerCase() : check.wallet;
    const next: SavedWallet = { id: crypto.randomUUID(), name: cleanName(input.name, data.wallets), wallet, since: near.now() };
    saved.resolve(next);
    return { ...data, wallets: [next, ...data.wallets] };
  });
  return saved.promise;
}

/** Only the name can be changed. Another address is another wallet, which has to be saved and paid for the first time. */
export const renameWallet = ({ ledger }: Desk, id: string, input: string): Promise<void> =>
  ledger.update((data) => {
    const name = cleanName(input, data.wallets.filter((wallet) => wallet.id !== id));
    return { ...data, wallets: data.wallets.map((wallet) => (wallet.id === id ? { ...wallet, name } : wallet)) };
  });

/** Takes it off the list. A wallet that was paid stays known, for the password and for the search for look-alikes. */
export const removeWallet = ({ ledger }: Desk, id: string): Promise<void> =>
  ledger.update((data) => {
    const wallet = data.wallets.find((one) => one.id === id)?.wallet ?? '';
    const payments = data.moves.filter((move) => move.kind === 'pay' && sameAddress(move.to, wallet)).map((move) => move.id);
    return { ...data, removed: [...new Set([...data.removed, ...payments])], wallets: data.wallets.filter((one) => one.id !== id) };
  });
