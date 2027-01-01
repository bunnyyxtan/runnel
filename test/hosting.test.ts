import { test } from 'node:test';
import assert from 'node:assert/strict';
import { headersFor, NEAR_ORIGINS } from '../server/headers.ts';
import worker from '../server/worker.ts';

const policy = (path: string): Map<string, string> => new Map(headersFor(path)['content-security-policy']!.split('; ').map((rule) => [rule.slice(0, rule.indexOf(' ')), rule.slice(rule.indexOf(' ') + 1)]));

test('only the real app may talk to NEAR, and nothing may load code from elsewhere', () => {
  assert.equal(policy('/app/').get('connect-src'), ["'self'", ...NEAR_ORIGINS].join(' '));
  for (const path of ['/', '/demo/', '/404.html', '/terms/', '/apple']) assert.equal(policy(path).get('connect-src'), "'none'", path);
  for (const path of ['/', '/app/', '/demo/', '/assets/signer.worker-x.js']) {
    assert.equal(policy(path).get('default-src'), "'none'");
    assert.equal(policy(path).get('script-src'), "'self'");
    assert.equal(policy(path).get('require-trusted-types-for'), "'script'");
    assert.ok(!headersFor(path)['content-security-policy']!.includes('unsafe'));
  }
  assert.equal(policy('/app/').get('frame-ancestors'), "'none'");
  assert.equal(policy('/assets/signer.worker-x.js').has('connect-src'), false, 'the worker with the keys cannot talk to anybody');
});

const KEY = 'canary-partner-key';
function hosted(over: { allowed?: boolean; country?: string } = {}) {
  const keys: string[] = [];
  const env = {
    ASSETS: { fetch: async (request: Request) => new Response('page', { status: request.url.endsWith('/missing') ? 404 : 200, headers: { 'content-type': 'text/html' } }) },
    QUOTE_LIMIT: { limit: async ({ key }: { key: string }) => { keys.push(key); return { success: over.allowed ?? true }; } },
    NEAR_INTENTS_KEY: KEY,
  };
  const ask = (path: string, init?: RequestInit) => worker.fetch(Object.assign(new Request(`https://app.test${path}`, init), { cf: { country: over.country ?? 'IN' } }), env);
  const quote = (origin = 'https://app.test') => ask('/api/quote', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer x', origin, 'cf-connecting-ip': '2001:db8:1:2:3:4:5:6' }, body: JSON.stringify({ kind: 'address', account: 'a'.repeat(64) }) });
  return { ask, quote, keys };
}

test('hosted version: pages get our headers, missing pages stay uncached', async () => {
  const { ask } = hosted();
  const page = await ask('/app/');
  assert.equal(page.headers.get('content-security-policy'), headersFor('/app/')['content-security-policy']);
  assert.equal(page.headers.get('cache-control'), 'no-cache');
  assert.match((await ask('/assets/a.js')).headers.get('cache-control')!, /immutable/);
  const missing = await ask('/assets/missing');
  assert.deepEqual([missing.status, missing.headers.get('cache-control')], [404, 'no-cache']);
});

test('hosted version: other sites, restricted places and too many requests are refused, and the key never shows', async () => {
  const answers = [await hosted().quote('https://evil.test'), await hosted({ country: 'KP' }).quote(), await hosted({ allowed: false }).quote()];
  assert.deepEqual(answers.map((answer) => answer.status), [403, 451, 429]);
  for (const answer of answers) assert.ok(!(await answer.text()).includes(KEY) && !JSON.stringify([...answer.headers]).includes(KEY));
  const { quote, keys } = hosted({ allowed: false });
  await quote();
  assert.deepEqual(keys, ['2001:db8:1:2'], 'one home network counts as one visitor');
});
