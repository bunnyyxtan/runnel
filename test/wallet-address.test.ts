import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkWallet, checksummed, groups } from '../src/core/wallet-address.ts';

const GOOD = ['0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed', '0xfB6916095ca1df60bB79Ce92cE3Ea74c37c5d359', '0xdbF03B407c01E7cD3CBea99509d93f8DDDC8C6FB', '0xD1220A0cf47c7B9Be7A2E6BA89F429762e7b9aDb'];
const none = { own: [], known: [] };
test('EIP-55 vectors', () => { for (const a of GOOD) assert.equal(checksummed(a.toLowerCase()), a); });
test('accepts good wallets, with spaces, and notes a missing checksum', () => {
  assert.deepEqual(checkWallet(` ${GOOD[0]}\n`, none), { ok: true, wallet: GOOD[0], unchecked: false });
  assert.deepEqual(checkWallet(GOOD[0]!.toLowerCase(), none), { ok: true, wallet: GOOD[0], unchecked: true });
});
test('one wrong letter case or character is caught', () => {
  assert.deepEqual(checkWallet(GOOD[0]!.replace('aAeb', 'aaeb'), none), { ok: false, problem: 'typo' });
  assert.deepEqual(checkWallet(GOOD[0]!.slice(0, -1), none), { ok: false, problem: 'length' });
  assert.deepEqual(checkWallet('0xZZ' + GOOD[0]!.slice(4), none), { ok: false, problem: 'format' });
  assert.deepEqual(checkWallet('TJRabPrwbZy45sbavfcjinPJC18kjpRTv8', none), { ok: false, problem: 'format' });
  assert.deepEqual(checkWallet('', none), { ok: false, problem: 'empty' });
});
test('refuses addresses that would lose the money', () => {
  for (const a of ['0x0000000000000000000000000000000000000000', '0x55d398326f99059fF775485246999027B3197955', '0x073c8a225c8cf9d3f9157f5c1a1dbe02407f5720', '0x000000000000000000000000000000000000dEaD'])
    assert.deepEqual(checkWallet(a, none), { ok: false, problem: 'not_a_wallet' }, a);
  assert.deepEqual(checkWallet(GOOD[1]!, { own: [GOOD[1]!.toLowerCase()], known: [] }), { ok: false, problem: 'own_address' });
});
test('stops look-alikes of a known wallet', () => {
  const known = GOOD[0]!, twin = checksummed('0x5aaeb605' + '1'.repeat(28) + 'beaed'.slice(1));
  assert.deepEqual(checkWallet(twin, { own: [], known: [known] }), { ok: false, problem: 'look_alike', known });
  assert.ok(checkWallet(known, { own: [], known: [known] }).ok);
});
test('groups of four keep every character', () => {
  assert.equal(groups(GOOD[0]!).join(''), GOOD[0]);
  assert.equal(groups(GOOD[0]!)[0], '0x');
  assert.equal(groups(GOOD[0]!).length, 11);
});
