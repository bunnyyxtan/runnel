import { ed25519 } from '@noble/curves/ed25519.js';
import { hmac } from '@noble/hashes/hmac.js';
import { sha512 } from '@noble/hashes/sha2.js';
import { randomBytes } from '@noble/hashes/utils.js';
import { entropyToMnemonic, mnemonicToEntropy, mnemonicToSeedSync } from '@scure/bip39';
import { wordlist } from '@scure/bip39/wordlists/english.js';
import { toHex, toUtf8 } from './encoding.ts';

const WORD_COUNT = 12;
const HARDENED = 0x80000000;
// NEAR's standard path is m/44'/397'/i', so other NEAR tools can find the same accounts from the same words.
const NEAR_PATH = [44, 397];

export interface AccountKey {
  /** The account name on NEAR: the public key in hex. */
  readonly id: string;
  readonly secret: Uint8Array;
}

export type ReadWords =
  | { ok: true; entropy: Uint8Array }
  | { ok: false; problem: 'length'; count: number }
  | { ok: false; problem: 'unknown'; at: number }
  | { ok: false; problem: 'checksum' };

export const newEntropy = (): Uint8Array => randomBytes(16);
export const entropyToWords = (entropy: Uint8Array): string => entropyToMnemonic(entropy, wordlist);
export const entropyToSeed = (entropy: Uint8Array): Uint8Array => mnemonicToSeedSync(entropyToWords(entropy));

export function readWords(text: string): ReadWords {
  const words = text.trim().toLowerCase().split(/[\s,]+/).filter(Boolean);
  if (words.length !== WORD_COUNT) return { ok: false, problem: 'length', count: words.length };
  const at = words.findIndex((word) => !wordlist.includes(word));
  if (at !== -1) return { ok: false, problem: 'unknown', at };
  try {
    return { ok: true, entropy: mnemonicToEntropy(words.join(' '), wordlist) };
  } catch {
    return { ok: false, problem: 'checksum' };
  }
}

/** SLIP-0010 for ed25519. Every step is hardened: the curve allows nothing else. */
export function derive(seed: Uint8Array, path: readonly number[]): Uint8Array {
  let node = hmac(sha512, toUtf8('ed25519 seed'), seed);
  for (const index of path) {
    const data = new Uint8Array(37);
    data.set(node.subarray(0, 32), 1);
    new DataView(data.buffer).setUint32(33, index + HARDENED);
    node = hmac(sha512, node.subarray(32), data);
  }
  return node.slice(0, 32);
}

export function accountKey(seed: Uint8Array, index: number): AccountKey {
  if (!Number.isInteger(index) || index < 0 || index >= HARDENED) throw new RangeError('account index');
  const secret = derive(seed, [...NEAR_PATH, index]);
  return { id: toHex(ed25519.getPublicKey(secret)), secret };
}
