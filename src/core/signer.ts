import { ed25519 } from '@noble/curves/ed25519.js';
import { randomBytes } from '@noble/hashes/utils.js';
import { checkInstruction, checkQuote, type Terms } from './checks.ts';
import { concat, fromHex, toBase58, toBase64, toUtf8 } from './encoding.ts';
import { type AccountKey, accountKey, entropyToSeed, entropyToWords, newEntropy, type ReadWords, readWords } from './phrase.ts';
import type { QuoteRow } from './schema.ts';
import { openLocal, openVault, sealLocal, type Sealed, sealVault } from './vault.ts';

export interface SignedText {
  readonly standard: 'raw_ed25519';
  readonly payload: string;
  readonly public_key: string;
  readonly signature: string;
}
export type WordsProblem = Exclude<ReadWords, { ok: true }>;

/** Everything that needs the recovery words. In the browser it runs inside a worker, and the words never leave it unasked. */
export interface Signer {
  create(): Promise<string>;
  restore(words: string): Promise<WordsProblem | null>;
  seal(password: string): Promise<Sealed>;
  unlock(password: string, vault: Sealed): Promise<boolean>;
  revealWords(password: string, vault: Sealed): Promise<string | null>;
  isPassword(password: string, vault: Sealed): Promise<boolean>;
  accountId(index: number): Promise<string>;
  signIn(index: number, salt: string, now: number): Promise<SignedText>;
  signTransfer(index: number, terms: Terms, row: QuoteRow, text: string, now: number): Promise<{ signed: SignedText; deadline: number }>;
  sealData(text: string): Promise<Sealed>;
  openData(sealed: Sealed): Promise<string | null>;
}

const SIGN_IN_LIFETIME_MS = 2 * 60_000;
// Versioned nonce of NEAR Intents: 4-byte prefix, version 0, contract salt, deadline, creation time, random tail.
const NONCE_PREFIX = '5628f6c600';

function nanoseconds(ms: number): Uint8Array {
  const bytes = new Uint8Array(8);
  new DataView(bytes.buffer).setBigInt64(0, BigInt(ms) * 1_000_000n, true);
  return bytes;
}

function signText(key: AccountKey, payload: string): SignedText {
  return {
    standard: 'raw_ed25519',
    payload,
    public_key: `ed25519:${toBase58(fromHex(key.id))}`,
    signature: `ed25519:${toBase58(ed25519.sign(toUtf8(payload), key.secret))}`,
  };
}

export function createSigner(): Signer {
  let entropy: Uint8Array | null = null;
  let seed: Uint8Array | null = null;

  const hold = (next: Uint8Array): void => {
    entropy = next;
    seed = entropyToSeed(next);
  };
  const open = (): { entropy: Uint8Array; seed: Uint8Array } => {
    if (!entropy || !seed) throw new Error('locked');
    return { entropy, seed };
  };

  return {
    async create() {
      hold(newEntropy());
      return entropyToWords(open().entropy);
    },
    async restore(words) {
      const read = readWords(words);
      if (!read.ok) return read;
      hold(read.entropy);
      return null;
    },
    seal: (password) => sealVault(password, open().entropy),
    async unlock(password, vault) {
      const opened = await openVault(password, vault);
      if (opened) hold(opened);
      return opened !== null;
    },
    async revealWords(password, vault) {
      const opened = await openVault(password, vault);
      return opened && entropyToWords(opened);
    },
    isPassword: async (password, vault) => (await openVault(password, vault)) !== null,
    accountId: async (index) => accountKey(open().seed, index).id,
    async signIn(index, salt, now) {
      if (!/^[0-9a-f]{8}$/.test(salt)) throw new Error('unexpected salt');
      const key = accountKey(open().seed, index);
      const deadline = now + SIGN_IN_LIFETIME_MS;
      const nonce = toBase64(concat(fromHex(NONCE_PREFIX + salt), nanoseconds(deadline), nanoseconds(now), randomBytes(7)));
      return signText(key, JSON.stringify({ signer_id: key.id, verifying_contract: 'intents.near', deadline: new Date(deadline).toISOString(), nonce, intents: [] }));
    },
    async signTransfer(index, terms, row, text, now) {
      const key = accountKey(open().seed, index);
      if (terms.from !== key.id) throw new Error('wrong account');
      checkQuote(terms, row, now);
      const deadline = checkInstruction(row, text, now);
      return { signed: signText(key, text), deadline };
    },
    sealData: (text) => sealLocal(open().seed, 'data', text),
    openData: (sealed) => openLocal(open().seed, 'data', sealed),
  };
}
