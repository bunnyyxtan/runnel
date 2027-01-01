import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isLost, type Move, settle } from '../src/core/moves.ts';
import type { QuoteRow } from '../src/core/schema.ts';

const START = Date.parse('2026-12-28T10:00:00Z'), MINUTE = 60_000;
const move = { id: 'x', kind: 'pay', state: 'sent', sentAt: START, deadline: START + 3 * 24 * 60 * MINUTE } as Move;
const row = (over: Partial<QuoteRow> = {}): QuoteRow => ({ depositAddress: 'x', status: 'SUCCESS', amountOut: 5n, txHashes: ['0xabc'], ...over }) as QuoteRow;

test('a payout counts as arrived when NEAR names the entry on the blockchain', () => {
  assert.deepEqual([settle(move, row(), START).state, settle(move, row(), START).txHash], ['done', '0xabc']);
});
test('without such an entry it stays open for a while, and is then finished without one', () => {
  const bare = row({ txHashes: [] });
  assert.equal(settle(move, bare, START + MINUTE).state, 'sent');
  assert.equal(settle(move, bare, null).state, 'sent');
  const later = settle(move, bare, START + 11 * MINUTE);
  assert.deepEqual([later.state, later.txHash], ['done', undefined]);
  assert.equal(settle({ ...move, kind: 'collect' }, bare, START).state, 'done', 'a move between own accounts has no entry');
});

test('once NEAR has started on a move it no longer counts as lost, even when the entry is missing', () => {
  const sent = { ...move, quoteEnds: START + 15 * MINUTE };
  assert.equal(isLost(sent, START + MINUTE), true);
  assert.equal(settle(sent, row({ status: 'PENDING_DEPOSIT' }), START + MINUTE), sent);
  for (const seen of [row({ status: 'PROCESSING' }), row({ status: 'SOMETHING_NEW' }), row({ txHashes: [] })]) {
    const next = settle(sent, seen, START + MINUTE);
    assert.deepEqual([next.state, isLost(next, START + MINUTE)], ['sent', false], seen.status);
    assert.equal(settle(next, seen, START + MINUTE), next, 'nothing new, nothing to save');
  }
});
test('a move is lost only between half a minute after the last try and 5 minutes before the quote ends', () => {
  const sent = { ...move, quoteEnds: START + 15 * MINUTE };
  assert.deepEqual([0.4, 0.6, 9.9, 10.1].map((minutes) => isLost(sent, START + minutes * MINUTE)), [false, true, true, false]);
  assert.deepEqual([5.4, 5.6].map((minutes) => isLost({ ...sent, triedAt: START + 5 * MINUTE }, START + minutes * MINUTE)), [false, true]);
  assert.equal(isLost(sent, null), false, 'without the time of NEAR nothing is decided');
  assert.equal(isLost(move, START + MINUTE), false, 'saved before the app kept the end of the quote');
  assert.equal(isLost({ ...sent, state: 'done' }, START + MINUTE), false);
  assert.equal(isLost({ ...sent, quoteEnds: START + 3 * 24 * 60 * MINUTE }, START + 11 * MINUTE), false, 'our server cannot make the time longer');
});
