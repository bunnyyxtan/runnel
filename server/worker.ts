// The hosted version for Cloudflare Workers: the built pages, our headers and the one API route.
import { createApi } from './api.ts';
import { cacheFor, headersFor } from './headers.ts';
import { visitor } from './limits.ts';

interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
  QUOTE_LIMIT: { limit(options: { key: string }): Promise<{ success: boolean }> };
  /** Set with "wrangler secret put". Never in a file. */
  NEAR_INTENTS_KEY?: string;
}
type Located = Request & { cf?: { country?: string; regionCode?: string } };

function answerApi(request: Request, env: Env, appOrigin: string): Promise<Response> {
  const api = createApi({
    partnerKey: env.NEAR_INTENTS_KEY,
    appOrigin,
    allow: async (key) => (await env.QUOTE_LIMIT.limit({ key })).success,
    clientKey: (from) => visitor(from.headers.get('cf-connecting-ip') ?? ''),
    place: (from: Located) => ({ country: from.cf?.country, region: from.cf?.regionCode }),
    log: (line) => console.log(line),
  });
  return api(request);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const { origin, pathname } = url;
    if (url.protocol === 'http:' && url.hostname !== 'localhost') {
      url.protocol = 'https:';
      return Response.redirect(url.href, 308);
    }
    if (pathname.startsWith('/api/')) return answerApi(request, env, origin);
    const page = await env.ASSETS.fetch(request);
    const headers = new Headers(page.headers);
    for (const [name, value] of Object.entries(headersFor(pathname))) headers.set(name, value);
    headers.set('cache-control', page.ok ? cacheFor(pathname) : 'no-cache');
    return new Response(page.body, { status: page.status, headers });
  },
};
