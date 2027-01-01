import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatAmount, parseAmount, UNIT } from '../src/core/money.ts';

const ok = (text: string) => { const r = parseAmount(text); assert.ok(r.ok, `${text} should be readable`); return r.value; };
test('reads the ways people type amounts', () => {
  assert.equal(ok('250'), 250n * UNIT);
  assert.equal(ok(' 1,250.50 '), 125050n * UNIT / 100n);
  assert.equal(ok('1,250,000'), 1250000n * UNIT);
  assert.equal(ok('250,5'), 2505n * UNIT / 10n);
  assert.equal(ok('1.250,50'), 125050n * UNIT / 100n);
  assert.equal(ok('.5'), UNIT / 2n);
  assert.equal(ok('0.000001'), UNIT / 1000000n);
  assert.equal(ok('1 250'), 1250n * UNIT);
  assert.equal(ok('1.250.000'), 1250000n * UNIT);
  assert.equal(ok('0,125'), UNIT / 8n);
  assert.equal(ok('0.125'), UNIT / 8n);
});
test('refuses what it cannot read for sure', () => {
  const bad = { '': 'empty', '0': 'zero', '0.00': 'zero', 'abc': 'unreadable', '-5': 'unreadable', '1e5': 'unreadable', '1,250': 'ambiguous', '1.250': 'ambiguous', '1.2.3': 'unreadable', '1,25,0': 'unreadable', '0.0000001': 'decimals', '9999999999999': 'large', '٢٥': 'unreadable' };
  for (const [text, problem] of Object.entries(bad)) assert.deepEqual(parseAmount(text), { ok: false, problem }, text);
});
test('shows amounts without inventing money', () => {
  assert.equal(formatAmount(0n), '0.00');
  assert.equal(formatAmount(1250n * UNIT), '1,250.00');
  assert.equal(formatAmount(999999n * UNIT / 1000n), '999.99', 'balances round down');
  assert.equal(formatAmount(UNIT / 1000000n, 6), '0.000001');
  assert.equal(formatAmount(UNIT * 1234567n / 1000000n, 6), '1.234567');
  assert.equal(formatAmount(10005062567120998n, 2, 'nearest'), '0.01');
  assert.equal(formatAmount(1n), '0.00');
});
