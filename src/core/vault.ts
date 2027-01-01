import { hkdf } from '@noble/hashes/hkdf.js';
import { scryptAsync } from '@noble/hashes/scrypt.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { randomBytes } from '@noble/hashes/utils.js';
import { concat, toUtf8 } from './encoding.ts';

type Bytes = Uint8Array<ArrayBuffer>;

/** The version fixes every parameter, so a changed record cannot ask for weaker ones. */
const VERSION = 1;
const SCRYPT = { N: 2 ** 17, r: 8, p: 1, dkLen: 32 } as const; // OWASP minimum, about 128 MB of memory
const MIN_PASSWORD = 10;

export interface Sealed {
  readonly version: typeof VERSION;
  readonly salt: Bytes;
  readonly iv: Bytes;
  readonly data: Bytes;
}
export type LocalRecord = 'data';

const COMMON = /^(.)\1+$|^(0?123456789|987654321|qwerty|password|passwort|iloveyou|letmein|abcdef|welcome|admin)/i;

export function passwordProblem(password: string): 'short' | 'common' | null {
  if ([...password].length < MIN_PASSWORD) return 'short';
  return COMMON.test(password) ? 'common' : null;
}

const label = (type: string, salt: Bytes): Bytes => concat(toUtf8(`client-addresses|v${VERSION}|${type}|`), salt) as Bytes;
const aesKey = (raw: Uint8Array): Promise<CryptoKey> => crypto.subtle.importKey('raw', raw as Bytes, 'AES-GCM', false, ['encrypt', 'decrypt']);

async function seal(raw: Uint8Array, type: string, salt: Bytes, plain: Uint8Array): Promise<Sealed> {
  const iv = randomBytes(12) as Bytes;
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: label(type, salt) }, await aesKey(raw), plain as Bytes);
  return { version: VERSION, salt, iv, data: new Uint8Array(data) };
}

/** Returns null when the key is wrong or the record was changed: AES-GCM cannot tell the two apart. */
async function open(raw: Uint8Array, type: string, sealed: Sealed): Promise<Uint8Array | null> {
  try {
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: sealed.iv, additionalData: label(type, sealed.salt) }, await aesKey(raw), sealed.data));
  } catch {
    return null;
  }
}

function checkVersion(sealed: Sealed): void {
  if (sealed.version !== VERSION) throw new Error('This record was saved by another version of the app');
}

// NFKC: the same password typed on another keyboard can arrive as different characters.
const passwordKey = (password: string, salt: Bytes): Promise<Uint8Array> => scryptAsync(toUtf8(password.normalize('NFKC')), salt, SCRYPT);
const localKey = (seed: Uint8Array, type: string, salt: Bytes): Uint8Array => hkdf(sha256, seed, salt, toUtf8(`client-addresses ${type} v${VERSION}`), 32);

export async function sealVault(password: string, entropy: Uint8Array): Promise<Sealed> {
  const salt = randomBytes(16) as Bytes;
  return seal(await passwordKey(password, salt), 'vault', salt, entropy);
}

export async function openVault(password: string, sealed: Sealed): Promise<Uint8Array | null> {
  checkVersion(sealed);
  return open(await passwordKey(password, sealed.salt), 'vault', sealed);
}

export async function sealLocal(seed: Uint8Array, type: LocalRecord, text: string): Promise<Sealed> {
  const salt = randomBytes(16) as Bytes;
  return seal(localKey(seed, type, salt), type, salt, toUtf8(text));
}

export async function openLocal(seed: Uint8Array, type: LocalRecord, sealed: Sealed): Promise<string | null> {
  checkVersion(sealed);
  const plain = await open(localKey(seed, type, sealed.salt), type, sealed);
  return plain && new TextDecoder().decode(plain);
}
