import * as v from 'valibot';
import { isRestricted, type Place } from './places.ts';
import { fromUpstream, QuoteAsk, toUpstream } from './quote-shapes.ts';

const UPSTREAM = 'https://1click.chaindefuser.com/v0/quote';
const UPSTREAM_TIMEOUT_MS = 20_000;
const MAX_BODY_BYTES = 4096;

export type ApiErrorCode = 'bad_request' | 'amount_too_low' | 'wallet_refused' | 'session_expired' | 'rate_limited' | 'unavailable' | 'not_allowed_here';

export interface ApiOptions {
  /** NEAR's partner key. The only secret of this server, and the only reason it exists. */
  partnerKey: string | undefined;
  appOrigin: string;
  allow: (visitor: string, ask: QuoteAsk['kind']) => Promise<boolean>;
  clientKey: (request: Request) => string;
  place: (request: Request) => Place;
  log: (line: string) => void;
  /** Both are replaced only in the tests and in the demo. */
  upstream?: typeof fetch;
  now?: () => number;
}

class Refusal extends Error {
  readonly status: number;
  readonly code: ApiErrorCode;
  constructor(status: number, code: ApiErrorCode) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

async function readBody(request: Request): Promise<string> {
  if (Number(request.headers.get('content-length')) > MAX_BODY_BYTES) throw new Refusal(413, 'bad_request');
  const decoder = new TextDecoder();
  let text = '';
  let size = 0;
  for await (const chunk of request.body ?? []) {
    size += chunk.byteLength;
    if (size > MAX_BODY_BYTES) throw new Refusal(413, 'bad_request');
    text += decoder.decode(chunk, { stream: true });
  }
  return text + decoder.decode();
}

function parseAsk(body: string): QuoteAsk {
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    throw new Refusal(400, 'bad_request');
  }
  const ask = v.safeParse(QuoteAsk, json);
  if (!ask.success) throw new Refusal(400, 'bad_request');
  return ask.output;
}

/** NEAR's own words never reach the browser: they are matched here and replaced by our codes. */
async function refusalFrom(response: Response): Promise<Refusal> {
  if (response.status === 401) return new Refusal(401, 'session_expired');
  const message = response.status === 400 ? await response.text().catch(() => '') : '';
  if (/amount is too low/i.test(message)) return new Refusal(422, 'amount_too_low');
  if (/recipient is not valid/i.test(message)) return new Refusal(422, 'wallet_refused');
  return new Refusal(503, 'unavailable');
}

/** A stateless handler for one route, POST /api/quote. It stores nothing and logs no address, amount, token or IP. */
export function createApi(options: ApiOptions): (request: Request) => Promise<Response> {
  const { partnerKey, appOrigin, allow, clientKey, place, log, upstream = fetch, now = Date.now } = options;

  const reply = (status: number, body: object): Response =>
    new Response(JSON.stringify(body), {
      status,
      headers: {
        'content-type': 'application/json',
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
        'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
      },
    });

  function checkCaller(request: Request): string {
    if (request.headers.get('origin') !== appOrigin) throw new Refusal(403, 'bad_request');
    if (!/^application\/json\b/i.test(request.headers.get('content-type') ?? '')) throw new Refusal(415, 'bad_request');
    if (isRestricted(place(request))) throw new Refusal(451, 'not_allowed_here');
    const authorization = request.headers.get('authorization') ?? '';
    if (!/^Bearer [\w.~+/=-]{1,4000}$/.test(authorization)) throw new Refusal(401, 'session_expired');
    return authorization;
  }

  async function askNear(ask: QuoteAsk, authorization: string): Promise<object> {
    if (!partnerKey) throw new Refusal(503, 'unavailable');
    // Asked once. A second try could leave two quotes behind for one tap.
    const response = await upstream(UPSTREAM, {
      method: 'POST',
      redirect: 'manual', // A redirect is not followed, so the key goes nowhere else: it is not "ok" below. Cloudflare refuses the value 'error'.
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      headers: { 'content-type': 'application/json', 'x-api-key': partnerKey, authorization },
      body: JSON.stringify(toUpstream(ask, now())),
    });
    if (!response.ok) throw await refusalFrom(response);
    return fromUpstream(await response.json());
  }

  return async (request) => {
    if (new URL(request.url).pathname !== '/api/quote') return reply(404, { error: 'bad_request' });
    if (request.method !== 'POST') return reply(405, { error: 'bad_request' });

    const started = Date.now();
    let kind = 'refused';
    let status = 200;
    try {
      const authorization = checkCaller(request);
      const ask = parseAsk(await readBody(request));
      kind = ask.kind;
      if (!(await allow(clientKey(request), ask.kind))) throw new Refusal(429, 'rate_limited');
      return reply(status, await askNear(ask, authorization));
    } catch (error) {
      const refusal = error instanceof Refusal ? error : new Refusal(503, 'unavailable');
      status = refusal.status;
      return reply(status, { error: refusal.code });
    } finally {
      log(`quote ${kind} ${status} ${Date.now() - started}ms`);
    }
  };
}
