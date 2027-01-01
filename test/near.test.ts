import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createNear } from '../src/core/near.ts';
import { createSigner } from '../src/core/signer.ts';
import { createFakeNear } from '../src/demo/fake-near.ts';

test('only NEAR says what time it is: not the device, not our own server', { timeout: 30_000 }, async () => {
  const truth = Date.parse('2026-12-28T10:00:00Z');
  const fake = createFakeNear({ now: () => truth, partnerKey: 'k' });
  const signer = createSigner();
  await signer.create();
  const quoteUrl = 'https://app.test/api/quote';
  const lying = async () => Response.json({ depositAddress: 'x', amountIn: '1', amountOut: '1', timestamp: '2027-06-01T00:00:00Z', meta: { timestamp: '2027-06-01T00:00:00Z' } });
  const near = createNear({ signer, quoteUrl, sleep: async () => {}, deviceNow: () => truth + 5 * 24 * 3600_000, fetch: ((url: string, init: RequestInit) => (url === quoteUrl ? lying() : fake.fetch(url, init))) as typeof fetch });
  assert.equal(near.nearTime(), null, 'unknown until NEAR has told it');
  await near.quotes(0);
  assert.equal(near.nearTime(), truth);
  await near.askQuote(0, { kind: 'address', account: await signer.accountId(0) });
  assert.equal(near.nearTime(), truth);
});

test('a list that cannot be read to its end is an error, never a short list', { timeout: 30_000 }, async () => {
  const now = Date.parse('2026-12-28T10:00:00Z');
  const fake = createFakeNear({ now: () => now, partnerKey: 'k' });
  const signer = createSigner();
  await signer.create();
  let next: string | null = null;
  const paged = async (url: string, init: RequestInit): Promise<Response> => {
    const answer = await fake.fetch(url, init);
    return url.includes('/v0/quotes') ? Response.json({ ...(await answer.json() as object), links: { next } }) : answer;
  };
  const near = createNear({ signer, quoteUrl: 'https://app.test/api/quote', sleep: async () => {}, deviceNow: () => now, fetch: paged as typeof fetch });
  assert.deepEqual(await near.quotes(0), []);
  for (next of ['https://elsewhere.test/v0/quotes?page[after]=x', '/v1/quotes?page[after]=x', '/v0/quotes?page[after]=forever']) {
    await assert.rejects(near.quotes(0), { problem: 'unavailable' });
    await assert.rejects(near.permanentAddress(0), { problem: 'unavailable' });
  }
});
