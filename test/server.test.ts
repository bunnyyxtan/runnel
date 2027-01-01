import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApi, type ApiOptions } from '../server/api.ts';
import { createLimiter } from '../server/limits.ts';

const A = 'a'.repeat(64), B = 'b'.repeat(64), AT = 'c'.repeat(64), WALLET = '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed', KEY = 'canary-partner-key', TOKEN = 'session-token-canary';
const upstreamOk = { quote: { depositAddress: AT, amountIn: '250010005062567120998', amountOut: '250000000000000000000', minAmountOut: '250000000000000000000', withdrawFee: '10005062567120998', deadline: '2026-12-31T00:00:00.000Z', extra: 'x' }, signature: 'secret-ish', quoteRequest: {} };

function setup(answer: () => Response | Promise<Response> = () => Response.json(upstreamOk, { status: 201 }), over: Partial<ApiOptions> = {}) {
  const sent: { url: string; init: RequestInit; body: Record<string, unknown> }[] = [], logs: string[] = [];
  const api = createApi({
    partnerKey: KEY, appOrigin: 'https://app.test', allow: async () => true, clientKey: () => '203.0.113.7', place: () => ({}), log: (line) => void logs.push(line),
    upstream: async (url, init) => { sent.push({ url: String(url), init: init!, body: JSON.parse(String(init!.body)) as Record<string, unknown> }); return answer(); }, ...over,
  });
  const post = (body: unknown, headers: Record<string, string> = {}) => api(new Request('https://app.test/api/quote', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${TOKEN}`, origin: 'https://app.test', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) }));
  return { api, post, sent, logs };
}
const pay = { kind: 'pay', from: A, wallet: WALLET, amount: '250000000000000000000', exact: 'receive', preview: false };

test('builds the payout request itself and returns only what the browser needs', async () => {
  const { post, sent } = setup();
  const res = await post(pay);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { depositAddress: AT, amountIn: '250010005062567120998', amountOut: '250000000000000000000' });
  const { url, init, body } = sent[0]!;
  assert.equal(url, 'https://1click.chaindefuser.com/v0/quote');
  const headers = new Headers(init.headers);
  assert.equal(headers.get('x-api-key'), KEY);
  assert.equal(headers.get('authorization'), `Bearer ${TOKEN}`);
  assert.equal(init.redirect, 'manual', 'the only way to refuse redirects that Node and Cloudflare share');
  const { deadline, ...fixed } = body;
  assert.ok(Date.parse(String(deadline)) > Date.now());
  const usdt = 'nep141:bnb-0x55d398326f99059ff775485246999027b3197955.omdep.near';
  assert.deepEqual(fixed, { dry: false, swapType: 'EXACT_OUTPUT', slippageTolerance: 0, originAsset: usdt, destinationAsset: usdt, amount: pay.amount, depositType: 'CONFIDENTIAL_INTENTS', refundType: 'CONFIDENTIAL_INTENTS', refundTo: A, recipientType: 'DESTINATION_CHAIN', recipient: WALLET });
});
test('a preview is a dry quote without an address', async () => {
  const { quote: { depositAddress: _gone, ...quote } } = upstreamOk;
  const { post, sent } = setup(() => Response.json({ quote }, { status: 201 }));
  assert.deepEqual(await (await post({ ...pay, exact: 'send', preview: true })).json(), { amountIn: quote.amountIn, amountOut: quote.amountOut });
  assert.equal(sent[0]!.body.dry, true);
  assert.equal(sent[0]!.body.swapType, 'EXACT_INPUT');
});
test('collect stays on the private side; a permanent address uses the fixed form', async () => {
  const { post, sent } = setup();
  await post({ kind: 'collect', from: A, to: B, amount: '5' });
  assert.equal(sent[0]!.body.recipientType, 'CONFIDENTIAL_INTENTS');
  assert.equal(sent[0]!.body.recipient, B);
  await post({ kind: 'address', account: A });
  assert.deepEqual(sent[1]!.body, { dry: false, swapType: 'ANY_INPUT', slippageTolerance: 50, originAsset: '1cs_v1:any', destinationAsset: '1cs_v1:original', amount: '0', depositType: 'INTENTS', refundType: 'INTENTS', refundTo: A, recipientType: 'CONFIDENTIAL_INTENTS', recipient: A, confidentiality: 'basic', deadline: '2038-01-01T00:00:00.000Z' });
});
test('refuses every wrong shape before calling NEAR', async () => {
  const { post, sent } = setup();
  const bad = [{}, [], 'null', '{', { ...pay, kind: 'other' }, { ...pay, extra: 1 }, { ...pay, appFees: [{ recipient: 'x', fee: 9 }] }, { ...pay, from: 'A'.repeat(64) }, { ...pay, from: 'a'.repeat(63) }, { ...pay, wallet: 'near.near' }, { ...pay, wallet: WALLET + '0' }, { ...pay, amount: '-1' }, { ...pay, amount: '0' }, { ...pay, amount: 5 }, { ...pay, amount: '1'.repeat(31) }, { ...pay, exact: 'maybe' }, { kind: 'collect', from: A, to: A, amount: '5' }, { kind: 'collect', from: A, to: WALLET, amount: '5' }];
  for (const body of bad) {
    const res = await post(body);
    assert.equal(res.status, 400, JSON.stringify(body));
    assert.deepEqual(await res.json(), { error: 'bad_request' });
  }
  assert.equal((await post({ ...pay, note: 'x'.repeat(5000) })).status, 413);
  assert.equal(sent.length, 0);
});
test('refuses other sites, other content types, missing sessions and other routes', async () => {
  const { api, post, sent } = setup();
  assert.equal((await post(pay, { origin: 'https://evil.test' })).status, 403);
  assert.equal((await post(pay, { 'sec-fetch-site': 'cross-site', origin: '' })).status, 403);
  assert.equal((await post(pay, { 'content-type': 'text/plain' })).status, 415);
  assert.equal((await post(pay, { authorization: '' })).status, 401);
  assert.equal((await post(pay, { authorization: 'Bearer a b\u0009c' })).status, 401);
  for (const [method, path] of [['GET', '/api/quote'], ['POST', '/api/quote/../x'], ['GET', '/api/status'], ['DELETE', '/api/quote']]) assert.ok([404, 405].includes((await api(new Request(`https://app.test${path}`, { method: method! }))).status), `${method} ${path}`);
  assert.equal(sent.length, 0);
});
test('own error codes, never the text of NEAR', async () => {
  const cases: [() => Response | Promise<Response>, number, string][] = [
    [() => Response.json({ message: 'Amount is too low for bridge, try at least 0' }, { status: 400 }), 422, 'amount_too_low'],
    [() => Response.json({ message: 'recipient is not valid' }, { status: 400 }), 422, 'wallet_refused'],
    [() => Response.json({ message: 'Invalid token' }, { status: 401 }), 401, 'session_expired'],
    [() => new Response(null, { status: 302, headers: { location: 'https://evil.test/' } }), 503, 'unavailable'],
    [() => Response.json({}, { status: 429 }), 503, 'unavailable'],
    [() => Response.json({ message: `leak ${KEY}` }, { status: 500 }), 503, 'unavailable'],
    [() => new Response('<html>', { status: 200 }), 503, 'unavailable'],
    [() => Response.json({ quote: { amountIn: 'x' } }), 503, 'unavailable'],
    [() => Promise.reject(new Error(`timeout ${KEY}`)), 503, 'unavailable'],
  ];
  for (const [answer, status, error] of cases) {
    const { post, sent, logs } = setup(answer);
    const res = await post(pay);
    assert.equal(res.status, status, error);
    assert.deepEqual(await res.json(), { error });
    assert.equal(sent.length, 1, 'never repeated');
    for (const secret of [KEY, TOKEN, A, WALLET, pay.amount, '203.0.113.7']) assert.ok(!logs.join().includes(secret), `log leaks ${secret}`);
    assert.match(logs[0]!, /^quote pay \d{3} \d+ms$/);
  }
});
test('without a partner key the server runs and says unavailable', async () => {
  const { post, sent } = setup(undefined, { partnerKey: undefined });
  const res = await post(pay);
  assert.deepEqual([res.status, await res.json(), sent.length], [503, { error: 'unavailable' }, 0]);
});
test('restricted places are refused, with regions of Ukraine', async () => {
  for (const [country, region, blocked] of [['KP', '', true], ['RU', '', true], ['UA', '43', true], ['UA', '30', false], ['IN', '', false], [undefined, undefined, false]] as const) {
    const { post } = setup(undefined, { place: () => ({ country, region }) });
    assert.equal((await post(pay)).status, blocked ? 451 : 200, `${country}-${region}`);
  }
});
test('rate limit: per visitor, per /64 for IPv6, and it recovers', async () => {
  let now = 0;
  const allow = createLimiter({ limit: 2, windowMs: 1000, now: () => now });
  assert.deepEqual([allow('1.1.1.1'), allow('1.1.1.1'), allow('1.1.1.1'), allow('2.2.2.2')], [true, true, false, true]);
  assert.deepEqual([allow('2001:db8:1:2:aaaa::1'), allow('2001:db8:1:2:bbbb::9'), allow('2001:db8:1:2::1'), allow('2001:db8:1:3::1')], [true, true, false, true]);
  now = 1001;
  assert.equal(allow('1.1.1.1'), true);
  const { post, sent } = setup(undefined, { allow: async () => false });
  assert.equal((await post(pay)).status, 429);
  assert.equal(sent.length, 0);
});
test('answers carry safe headers, and no other site may read them', async () => {
  const { api, post } = setup();
  const preflight = await api(new Request('https://api.test/api/quote', { method: 'OPTIONS', headers: { origin: 'https://evil.test', 'access-control-request-method': 'POST' } }));
  assert.equal(preflight.status, 405);
  for (const answer of [await post(pay), preflight]) {
    assert.equal(answer.headers.get('cache-control'), 'no-store');
    assert.equal(answer.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(answer.headers.get('content-security-policy'), "default-src 'none'; frame-ancestors 'none'");
    assert.equal(answer.headers.get('access-control-allow-origin'), null);
  }
});
