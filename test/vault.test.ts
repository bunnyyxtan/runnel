import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openLocal, openVault, passwordProblem, sealLocal, sealVault, type Sealed } from '../src/core/vault.ts';
import { toHex } from '../src/core/encoding.ts';

const entropy = new Uint8Array(16).fill(7);
const seed = new Uint8Array(64).fill(9);
const flip = (bytes: Uint8Array<ArrayBuffer>, at: number) => { const copy = bytes.slice(); copy[at]! ^= 1; return copy; };

test('vault opens with the password and with nothing else', { timeout: 60_000 }, async () => {
  const sealed = await sealVault('correct horse 1', entropy);
  assert.equal(toHex((await openVault('correct horse 1', sealed))!), toHex(entropy));
  assert.equal(await openVault('correct horse 2', sealed), null);
  assert.equal(await openVault('correct horse 1', { ...sealed, data: flip(sealed.data, 3) }), null);
  assert.equal(await openVault('correct horse 1', { ...sealed, iv: flip(sealed.iv, 0) }), null);
  assert.equal(await openVault('correct horse 1', { ...sealed, salt: flip(sealed.salt, 0) }), null);
  await assert.rejects(openVault('correct horse 1', { ...sealed, version: 2 } as unknown as Sealed), /version/);
  const again = await sealVault('correct horse 1', entropy);
  assert.notEqual(toHex(again.salt), toHex(sealed.salt));
  assert.notEqual(toHex(again.iv), toHex(sealed.iv));
});
test('the same password typed on another keyboard still opens the vault', { timeout: 60_000 }, async () => {
  const sealed = await sealVault('caf\u00e9 is open', entropy);
  assert.ok(await openVault('cafe\u0301 is open', sealed));
});
test('local data: bound to the seed and to its record type', async () => {
  const sealed = await sealLocal(seed, 'data', '{"clients":["Ana"]}');
  assert.equal(await openLocal(seed, 'data', sealed), '{"clients":["Ana"]}');
  assert.equal(await openLocal(seed, 'other' as 'data', sealed), null, 'a record cannot be passed off as another type');
  assert.equal(await openLocal(new Uint8Array(64), 'data', sealed), null);
  assert.ok(!Buffer.from(sealed.data).includes('Ana'));
});
test('password rules are few and clear', () => {
  assert.equal(passwordProblem('short'), 'short');
  assert.equal(passwordProblem('password123'), 'common');
  assert.equal(passwordProblem('aaaaaaaaaaaa'), 'common');
  assert.equal(passwordProblem('1234567890'), 'common');
  assert.equal(passwordProblem('blue tram at noon'), null);
});
