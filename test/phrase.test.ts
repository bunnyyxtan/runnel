import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ed25519 } from '@noble/curves/ed25519.js';
import { fromHex, toHex } from '../src/core/encoding.ts';
import { accountKey, derive, entropyToWords, newEntropy, readWords } from '../src/core/phrase.ts';

// Official vectors: SLIP-0010, "Test vector 1 for ed25519" and "Test vector 2 for ed25519".
const V1 = '000102030405060708090a0b0c0d0e0f';
const V2 = 'fffcf9f6f3f0edeae7e4e1dedbd8d5d2cfccc9c6c3c0bdbab7b4b1aeaba8a5a29f9c999693908d8a8784817e7b7875726f6c696663605d5a5754514e4b484542';
const vectors: [string, number[], string, string][] = [
  [V1, [], '2b4be7f19ee27bbf30c667b642d5f4aa69fd169872f8fc3059c08ebae2eb19e7', 'a4b2856bfec510abab89753fac1ac0e1112364e7d250545963f135f2a33188ed'],
  [V1, [0], '68e0fe46dfb67e368c75379acec591dad19df3cde26e63b93a8e704f1dade7a3', '8c8a13df77a28f3445213a0f432fde644acaa215fc72dcdf300d5efaa85d350c'],
  [V1, [0, 1, 2, 2, 1000000000], '8f94d394a8e8fd6b1bc2f3f49f5c47e385281d5c17e65324b0f62483e37e8793', '3c24da049451555d51a7014a37337aa4e12d41e485abccfa46b47dfb2af54b7a'],
  [V2, [], '171cb88b1b3c1db25add599712e36245d75bc65a1a5c9e18d76f9f2b1eab4012', '8fe9693f8fa62a4305a140b9764c5ee01e455963744fe18204b4fb948249308a'],
  [V2, [0, 2147483647, 1, 2147483646, 2], '551d333177df541ad876a60ea71f00447931c0a9da16f227c11ea080d7391b8d', '47150c75db263559a70d5778bf36abbab30fb061ad69f69ece61a72b0cfa4fc0'],
];
test('SLIP-0010 derivation gives the official keys', () => {
  for (const [seed, path, secret, pub] of vectors) {
    const key = derive(fromHex(seed), path);
    assert.equal(toHex(key), secret);
    assert.equal(toHex(ed25519.getPublicKey(key)), pub);
  }
});

test('12 words round trip, and the checksum catches a wrong word', () => {
  const words = 'legal winner thank year wave sausage worth useful legal winner thank yellow';
  const read = readWords(`  ${words.toUpperCase().replaceAll(' ', '\n ')} `);
  assert.ok(read.ok);
  assert.equal(toHex(read.entropy), '7f'.repeat(16));
  assert.equal(entropyToWords(read.entropy), words);
  assert.deepEqual(readWords(words.replace('yellow', 'year')), { ok: false, problem: 'checksum' });
  assert.deepEqual(readWords(words.replace('sausage', 'sausge')), { ok: false, problem: 'unknown', at: 5 });
  assert.deepEqual(readWords('legal winner'), { ok: false, problem: 'length', count: 2 });
});

test('new phrases are 128 bit and different', () => {
  const [a, b] = [newEntropy(), newEntropy()];
  assert.equal(a.length, 16);
  assert.notEqual(toHex(a), toHex(b));
});

test('accounts are stable, distinct and use NEAR path 44/397/i', () => {
  const seed = fromHex(V2);
  assert.equal(accountKey(seed, 3).id, toHex(ed25519.getPublicKey(derive(seed, [44, 397, 3]))));
  assert.match(accountKey(seed, 0).id, /^[0-9a-f]{64}$/);
  assert.notEqual(accountKey(seed, 0).id, accountKey(seed, 1).id);
  assert.throws(() => accountKey(seed, -1));
  assert.throws(() => accountKey(seed, 2 ** 31));
});
