import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CheckError, checkInstruction, checkQuote, MAX_FEE, TREASURY, USDT, type Terms } from '../src/core/checks.ts';
import type { QuoteRow } from '../src/core/schema.ts';

const FROM = 'a'.repeat(64), MAIN = 'b'.repeat(64), AT = 'c'.repeat(64), WALLET = '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed';
const one = 10n ** 18n, now = Date.parse('2026-12-28T10:00:00Z');
const collect: Terms = { kind: 'collect', from: FROM, to: MAIN, asset: USDT, maxIn: 5n * one, minOut: 5n * one };
const pay: Terms = { kind: 'pay', from: MAIN, to: WALLET, asset: USDT, maxIn: 250n * one + 20n * one / 1000n, minOut: 250n * one };
const row = (over: Partial<QuoteRow> = {}): QuoteRow => ({ depositAddress: AT, recipient: MAIN, refundTo: FROM, originAsset: USDT, destinationAsset: USDT, amountIn: 5n * one, amountOut: 5n * one, appFees: [], status: 'PENDING_DEPOSIT', confidentiality: 'basic', createdAt: '2026-12-28T09:59:00Z', txHashes: [], requestDeadline: '2026-12-28T10:14:00Z', ...over });
const payRow = (over: Partial<QuoteRow> = {}): QuoteRow => row({ recipient: WALLET, refundTo: MAIN, amountIn: 250n * one + 10n * one / 1000n, amountOut: 250n * one, ...over });
const code = (want: string) => (error: unknown) => error instanceof CheckError && error.code === want;

test('a clean quote passes', () => {
  checkQuote(collect, row(), now);
  checkQuote(pay, payRow(), now);
});
test('a payout that would stay inside NEAR is refused', () => {
  // NEAR takes a wallet address in small letters for the name of a NEAR account, and moving money there is free.
  assert.throws(() => checkQuote(pay, payRow({ recipient: WALLET.toLowerCase() }), now), code('recipient'));
  assert.throws(() => checkQuote(pay, payRow({ amountIn: 250n * one }), now), code('delivery'));
});
test('every changed field of a quote is refused', () => {
  const bad: [string, Partial<QuoteRow>][] = [
    ['recipient', { recipient: 'd'.repeat(64) }], ['refund', { refundTo: 'd'.repeat(64) }], ['coin', { originAsset: 'nep141:other' }], ['coin', { destinationAsset: 'nep141:other' }],
    ['amount', { amountIn: 5n * one + 1n }], ['amount', { amountOut: 5n * one - 1n }], ['fee', { appFees: [{ recipient: 'x', fee: 1 }] }],
    ['status', { status: 'PROCESSING' }], ['privacy', { confidentiality: 'public' }], ['address', { depositAddress: 'evil.near' }], ['address', { depositAddress: MAIN }],
    ['deadline', { requestDeadline: '2026-12-28T10:00:05Z' }], ['deadline', { requestDeadline: undefined as never }],
  ];
  for (const [want, over] of bad) assert.throws(() => checkQuote(collect, row(over), now), code(want), `${want} ${JSON.stringify(Object.keys(over))}`);
});
test('payouts have a fee ceiling even if the shown figures allow more', () => {
  const greedy: Terms = { ...pay, maxIn: 250n * one + MAX_FEE + 1n };
  assert.throws(() => checkQuote(greedy, payRow({ amountIn: greedy.maxIn }), now), code('fee'));
});
test('a collect may only go between own accounts at full value', () => {
  assert.throws(() => checkQuote({ ...collect, minOut: 5n * one - 1n }, row({ amountOut: 5n * one - 1n }), now), code('fee'));
});

const token = `imt:${TREASURY}:${USDT}`;
const message = (over: object = {}, intent: object = {}, tokens: object = { [token]: (5n * one).toString() }) => JSON.stringify({ verifying_contract: 'intents.far', signer_id: FROM, deadline: '2026-12-31T10:00:00.000Z', nonce: btoa('n'.repeat(32)), intents: [{ intent: 'transfer', receiver_id: AT, tokens, ...intent }], ...over });
const check = (text: string, at = now) => checkInstruction(row(), text, at);

test('a clean instruction passes and tells its deadline', () => assert.equal(check(message()), Date.parse('2026-12-31T10:00:00Z')));
test('every changed field of an instruction is refused', () => {
  const bad: [string, string][] = [
    ['contract', message({ verifying_contract: 'intents.near' })], ['signer', message({ signer_id: MAIN })],
    ['deadline', message({ deadline: '2026-12-28T09:00:00.000Z' })], ['deadline', message({ deadline: '2027-01-20T09:00:00.000Z' })], ['deadline', message({ deadline: 'soon' })],
    ['shape', message({ nonce: btoa('short') })], ['shape', message({ intents: [] })], ['shape', message({ extra: 1 })], ['shape', message({}, { memo: 'x' })], ['shape', message({}, { intent: 'ft_withdraw' })],
    ['shape', JSON.stringify({ ...JSON.parse(message()), intents: [...JSON.parse(message()).intents, ...JSON.parse(message()).intents] })],
    ['receiver', message({}, { receiver_id: 'd'.repeat(64) })], ['coin', message({}, {}, { ['imt:' + 'e'.repeat(64) + ':' + USDT]: (5n * one).toString() })],
    ['coin', message({}, {}, { [token]: (5n * one).toString(), other: '1' })], ['amount', message({}, {}, { [token]: (5n * one + 1n).toString() })], ['amount', message({}, {}, { [token]: '0x1' })],
    ['shape', 'not json'], ['shape', '[]'], ['shape', 'null'],
  ];
  for (const [want, text] of bad) assert.throws(() => check(text), code(want), `${want}: ${text.slice(0, 200)}`);
});
test('text with two readings is refused: repeated keys, spaces, escapes', () => {
  const clean = message();
  const twice = clean.replace(`"receiver_id":"${AT}"`, `"receiver_id":"${'d'.repeat(64)}","receiver_id":"${AT}"`);
  for (const text of [twice, clean.replace('{', '{ '), clean.replace('transfer', '\\u0074ransfer'), clean + '\n']) assert.throws(() => check(text), code('ambiguous'));
});
