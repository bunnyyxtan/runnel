// Runs our server inside Cloudflare's own runtime, because it does not behave like Node in every detail.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { convertV4MiniflareOptions, Miniflare, Response, type Request } from 'miniflare';
import { build, type Rolldown } from 'vite';

const KEY = 'canary-partner-key', SITE = 'https://app.test';
const date = /"compatibility_date": "([\d-]+)"/.exec(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8'))![1]!;

test('in the runtime of Cloudflare: a quote gets through, a redirect of NEAR is not followed, refused places are refused', { timeout: 90_000 }, async (t) => {
  const built = await build({ configFile: false, logLevel: 'silent', ssr: { noExternal: true }, build: { ssr: 'server/worker.ts', write: false } }) as Rolldown.RolldownOutput;
  const seen: { url: string; key: string | null; body: string }[] = [];
  let answer = (): Response => Response.json({ quote: { amountIn: '10', amountOut: '9', depositAddress: 'c'.repeat(64) } }, { status: 201 });
  const cloud = new Miniflare(convertV4MiniflareOptions({
    modules: true, script: built.output[0].code, compatibilityDate: date,
    bindings: { NEAR_INTENTS_KEY: KEY },
    ratelimits: { QUOTE_LIMIT: { namespace_id: '1', simple: { limit: 3, period: 60 } } },
    serviceBindings: { ASSETS: () => new Response('page') },
    outboundService: async (request: Request) => {
      seen.push({ url: request.url, key: request.headers.get('x-api-key'), body: await request.text() });
      return answer();
    },
  }));
  t.after(() => cloud.dispose());
  const quote = (country: 'IN' | 'KP' = 'IN', ip = '203.0.113.7') => cloud.dispatchFetch(`${SITE}/api/quote`, {
    method: 'POST', cf: { country }, body: JSON.stringify({ kind: 'address', account: 'a'.repeat(64) }),
    headers: { origin: SITE, 'content-type': 'application/json', authorization: 'Bearer x', 'cf-connecting-ip': ip },
  });

  const good = await quote();
  assert.deepEqual([good.status, await good.json()], [200, { amountIn: '10', amountOut: '9', depositAddress: 'c'.repeat(64) }]);
  assert.deepEqual([seen[0]!.url, seen[0]!.key], ['https://1click.chaindefuser.com/v0/quote', KEY]);

  answer = () => new Response(null, { status: 302, headers: { location: 'https://evil.test/' } });
  assert.equal((await quote()).status, 503);
  assert.deepEqual(seen.map(({ url }) => new URL(url).host), ['1click.chaindefuser.com', '1click.chaindefuser.com'], 'the key goes nowhere else');

  assert.equal((await quote('KP')).status, 451);
  assert.equal((await quote()).status, 503);
  assert.equal((await quote()).status, 429, 'the fourth request within a minute');
  assert.equal((await quote('IN', '203.0.113.8')).status, 503, 'another visitor is not affected');

  const plain = await cloud.dispatchFetch('http://app.test/app/?a=1', { redirect: 'manual' });
  assert.deepEqual([plain.status, plain.headers.get('location')], [308, 'https://app.test/app/?a=1'], 'never without encryption');
  assert.equal((await cloud.dispatchFetch('http://localhost/app/', { redirect: 'manual' })).status, 200, 'except on the own computer');
});
