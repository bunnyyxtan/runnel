import { keccak_256 } from '@noble/hashes/sha3.js';
import { toHex, toUtf8 } from './encoding.ts';

/** Addresses nobody can spend from, or that belong to the payment service itself. Money sent there is gone. */
const NOT_A_WALLET = new Set([
  '0x0000000000000000000000000000000000000000',
  '0x000000000000000000000000000000000000dead',
  '0x55d398326f99059ff775485246999027b3197955', // the USDT contract
  '0x073c8a225c8cf9d3f9157f5c1a1dbe02407f5720', // NEAR's shared address on BNB Chain
]);

export type WalletProblem = 'empty' | 'format' | 'length' | 'typo' | 'not_a_wallet' | 'own_address';
export type WalletCheck =
  | { ok: true; wallet: string; /** No checksum in what was typed, so a typo could not be detected. */ unchecked: boolean }
  | { ok: false; problem: WalletProblem }
  | { ok: false; problem: 'look_alike'; known: string };

/** EIP-55: the pattern of capitals is a checksum. */
export function checksummed(address: string): string {
  const plain = address.slice(2).toLowerCase();
  const hash = toHex(keccak_256(toUtf8(plain)));
  return '0x' + [...plain].map((char, i) => (parseInt(hash[i]!, 16) >= 8 ? char.toUpperCase() : char)).join('');
}

export const sameAddress = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

/** "0x" and then groups of four, for reading aloud and comparing. */
export const groups = (address: string): string[] => ['0x', ...(address.slice(2).match(/.{1,4}/g) ?? [])];

const ends = (address: string): string => address.slice(2, 6).toLowerCase() + address.slice(-4).toLowerCase();

/**
 * `known`: wallets that were really paid. Only they are free from the search for look-alikes. A saved one is compared like
 * any other, because somebody may have saved the wrong one.
 */
export function checkWallet(input: string, { own, known, saved = [] }: { own: readonly string[]; known: readonly string[]; saved?: readonly string[] }): WalletCheck {
  const text = input.replace(/\s/g, '');
  if (!text) return { ok: false, problem: 'empty' };
  if (!/^0x[0-9a-f]*$/i.test(text)) return { ok: false, problem: 'format' };
  if (text.length !== 42) return { ok: false, problem: 'length' };

  const lower = text.toLowerCase();
  const wallet = checksummed(text);
  const digits = text.slice(2);
  const unchecked = digits === digits.toLowerCase() || digits === digits.toUpperCase();
  if (!unchecked && digits !== wallet.slice(2)) return { ok: false, problem: 'typo' };
  if (NOT_A_WALLET.has(lower)) return { ok: false, problem: 'not_a_wallet' };
  if (own.some((address) => sameAddress(address, lower))) return { ok: false, problem: 'own_address' };

  const isKnown = known.some((address) => sameAddress(address, lower));
  const twin = isKnown ? undefined : [...known, ...saved].find((address) => ends(address) === ends(wallet) && !sameAddress(address, lower));
  return twin ? { ok: false, problem: 'look_alike', known: twin } : { ok: true, wallet, unchecked };
}
