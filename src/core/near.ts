import * as v from 'valibot';
import type { QuoteAsk } from '../../server/quote-shapes.ts';
import { Balances, type QuoteRow, QuoteList, Refreshed, Session, Unsigned } from './schema.ts';
import type { SignedText, Signer } from './signer.ts';

export type { QuoteAsk };

const NEAR_API = 'https://1click.chaindefuser.com';
const RPC = ['https://rpc.fastnear.com', 'https://free.rpc.fastnear.com', 'https://rpc.mainnet.near.org'];
const READ_TIMEOUT_MS = 20_000;
const SUBMIT_TIMEOUT_MS = 30_000;
const READ_GAPS_MS = [1000, 3000];
const FIND_TRIES = 6;
// ponytail: 10,000 entries per account. Beyond that the history would have to be kept on the device.
const MAX_PAGES = 200;
const RENEW_BEFORE_MS = 60_000;
const CLOCK_TOLERANCE_MS = 20_000;

export type NearProblem = 'no_connection' | 'refused' | 'unavailable' | 'amount_too_low' | 'wallet_refused' | 'session_expired' | 'rate_limited' | 'not_allowed_here' | 'bad_request' | 'quote_missing' | 'address_unsound';
export class NearError extends Error {
  readonly problem: NearProblem;
  constructor(problem: NearProblem) {
    super(problem);
    this.name = 'NearError';
    this.problem = problem;
  }
}

const ServerQuote = v.object({ amountIn: v.pipe(v.string(), v.regex(/^\d+$/)), amountOut: v.pipe(v.string(), v.regex(/^\d+$/)), depositAddress: v.optional(v.string()) });
const ServerProblem = v.object({ error: v.picklist(['bad_request', 'amount_too_low', 'wallet_refused', 'session_expired', 'rate_limited', 'unavailable', 'not_allowed_here']) });
const Timed = v.object({ timestamp: v.optional(v.string()), meta: v.optional(v.object({ timestamp: v.optional(v.string()) })) });
const RpcAnswer = v.object({ result: v.object({ result: v.array(v.number()) }) });

export interface NearOptions {
  signer: Pick<Signer, 'accountId' | 'signIn'>;
  /** Address of our own quote endpoint. */
  quoteUrl: string;
  fetch: typeof fetch;
  sleep: (ms: number) => Promise<void>;
  deviceNow: () => number;
}
interface OpenSession {
  access: string;
  refresh: string;
  renewAt: number;
}
interface Answer {
  status: number;
  body: unknown;
}
const JSON_TYPE = { 'content-type': 'application/json' };

export type Near = ReturnType<typeof createNear>;

/** Talks to NEAR straight from the browser. Only the request for a quote goes through our own server. */
export function createNear({ signer, quoteUrl, fetch, sleep, deviceNow }: NearOptions) {
  const sessions = new Map<number, Promise<OpenSession>>();
  let clockOffset = 0;
  let timeKnown = false;
  const now = (): number => deviceNow() + clockOffset;

  /** NEAR puts its own time into its answers. Neither a phone with a wrong clock nor our own server may decide what time it is. */
  function noteTime(body: unknown): void {
    const timed = v.safeParse(Timed, body);
    const time = timed.success ? Date.parse(timed.output.meta?.timestamp ?? timed.output.timestamp ?? '') : NaN;
    if (Number.isNaN(time)) return;
    clockOffset = time - deviceNow();
    timeKnown = true;
  }

  async function call(url: string, init: RequestInit = {}, timeout = READ_TIMEOUT_MS): Promise<Answer> {
    let response: Response;
    let body: unknown;
    try {
      response = await fetch(url, { ...init, redirect: 'error', credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(timeout) });
      body = await response.json().catch(() => null);
    } catch {
      throw new NearError('no_connection');
    }
    if (url.startsWith(NEAR_API)) noteTime(body);
    return { status: response.status, body };
  }

  /** Repeats a call that only reads. Never used for a signed transfer or a quote. */
  async function read(url: string, init: RequestInit = {}): Promise<Answer> {
    for (const gap of READ_GAPS_MS) {
      const answer = await call(url, init).catch(() => null);
      if (answer && answer.status < 500 && answer.status !== 429) return answer;
      await sleep(gap);
    }
    return call(url, init);
  }

  function shaped<T extends v.GenericSchema>(shape: T, answer: Answer): v.InferOutput<T> {
    if (answer.status >= 400) throw new NearError(answer.status === 401 ? 'session_expired' : answer.status >= 500 ? 'unavailable' : 'refused');
    const result = v.safeParse(shape, answer.body);
    if (!result.success) throw new NearError('unavailable');
    return result.output;
  }

  async function salt(): Promise<string> {
    const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'query', params: { request_type: 'call_function', finality: 'final', account_id: 'intents.near', method_name: 'current_salt', args_base64: 'e30=' } });
    for (const url of RPC) {
      const answer = await call(url, { method: 'POST', headers: JSON_TYPE, body }).catch(() => null);
      const parsed = v.safeParse(RpcAnswer, answer?.body);
      if (!parsed.success) continue;
      const text = new TextDecoder().decode(Uint8Array.from(parsed.output.result.result));
      const found = /^"([0-9a-f]{8})"$/.exec(text);
      if (found) return found[1]!;
    }
    throw new NearError('no_connection');
  }

  async function signIn(index: number): Promise<OpenSession> {
    const attempt = async (): Promise<Answer> => {
      const signedData = await signer.signIn(index, await salt(), now());
      return read(`${NEAR_API}/v0/auth/authenticate`, { method: 'POST', headers: JSON_TYPE, body: JSON.stringify({ signedData }) });
    };
    const before = clockOffset;
    let answer = await attempt();
    // Refused, and the answer shows that this device's clock is off: once more with NEAR's time.
    if (answer.status >= 400 && Math.abs(clockOffset - before) > CLOCK_TOLERANCE_MS) answer = await attempt();
    const session = shaped(Session, answer);
    return { access: session.accessToken, refresh: session.refreshToken, renewAt: now() + session.expiresIn * 1000 - RENEW_BEFORE_MS };
  }

  async function renew(index: number, old: OpenSession): Promise<OpenSession> {
    const answer = await read(`${NEAR_API}/v0/auth/refresh`, { method: 'POST', headers: JSON_TYPE, body: JSON.stringify({ refreshToken: old.refresh }) });
    if (answer.status >= 400) return signIn(index);
    const fresh = shaped(Refreshed, answer);
    return { ...old, access: fresh.accessToken, renewAt: now() + fresh.expiresIn * 1000 - RENEW_BEFORE_MS };
  }

  /** One sign-in per account, shared by everybody who asks at the same time. */
  async function authorization(index: number): Promise<string> {
    const known = sessions.get(index);
    const next = known ? known.then((session) => (now() < session.renewAt ? session : renew(index, session))) : signIn(index);
    sessions.set(index, next);
    try {
      return `Bearer ${(await next).access}`;
    } catch (error) {
      if (sessions.get(index) === next) sessions.delete(index);
      throw error;
    }
  }

  /** Makes a call as this account. If NEAR no longer knows the session, once more with a new one. */
  async function as(index: number, ask: (authorization: string) => Promise<Answer>): Promise<Answer> {
    const answer = await ask(await authorization(index));
    if (answer.status !== 401) return answer;
    sessions.delete(index);
    return ask(await authorization(index));
  }
  const readAs = (index: number, path: string): Promise<Answer> => as(index, (authorization) => read(NEAR_API + path, { headers: { authorization } }));

  /** The account's list page by page, newest first. A list that cannot be followed to its end is an error: "not found" must be certain. */
  async function* pages(index: number, query: string): AsyncGenerator<QuoteRow[], void> {
    let path = `/v0/quotes?${query}`;
    for (let i = 0; i < MAX_PAGES; i++) {
      const { data, links } = shaped(QuoteList, await readAs(index, path));
      yield data.map((item) => item.attributes);
      if (!links?.next) return;
      if (!links.next.startsWith('/v0/quotes?')) break;
      path = links.next;
    }
    throw new NearError('unavailable');
  }

  return {
    now,
    /** Null until NEAR has told its time once. Whether a signed transfer has expired is decided only with this one. */
    nearTime: (): number | null => (timeKnown ? now() : null),

    /** Private balance per coin. */
    async balances(index: number): Promise<Map<string, bigint>> {
      const { balances } = shaped(Balances, await readAs(index, '/v0/account/balances'));
      const totals = new Map<string, bigint>();
      for (const { tokenId, available } of balances) totals.set(tokenId, (totals.get(tokenId) ?? 0n) + available);
      return totals;
    },

    /** The account's own quotes and arrived payments, newest first, back to `since`. */
    async quotes(index: number, since = 0): Promise<QuoteRow[]> {
      const rows: QuoteRow[] = [];
      for await (const found of pages(index, 'page[size]=50')) {
        rows.push(...found);
        if (found.some((row) => Date.parse(row.createdAt) < since)) break;
      }
      return rows.filter((row) => Date.parse(row.createdAt) >= since);
    },

    /** The permanent address as NEAR itself knows it. Null only when NEAR clearly answered "none". One that is not exactly what we ask for is never used. */
    async permanentAddress(index: number): Promise<{ inbox: string; address: string; createdAt: string } | null> {
      const id = await signer.accountId(index);
      let row: QuoteRow | undefined;
      for await (const found of pages(index, 'filter[swapType]=ANY_INPUT')) {
        row = found.find((item) => item.originAsset === '1cs_v1:any' && item.destinationAsset === '1cs_v1:original');
        if (row) break;
      }
      if (!row) return null;
      const address = row.addresses?.find((item) => item.blockchain === 'bsc')?.address ?? '';
      const sound = row.recipient === id && row.refundTo === id && row.confidentiality === 'basic' && row.appFees.length === 0 && Date.parse(row.requestDeadline ?? '') === Date.UTC(2038, 0, 1);
      if (!sound || !/^0x[0-9a-fA-F]{40}$/.test(address)) throw new NearError('address_unsound');
      return { inbox: row.depositAddress, address, createdAt: row.createdAt };
    },

    /** NEAR's own record of one quote, asked for without our server. It can take a moment to appear. */
    async findQuote(index: number, depositAddress: string): Promise<QuoteRow> {
      for (let i = 0; i < FIND_TRIES; i++) {
        if (i > 0) await sleep(1000);
        const { value: newest } = await pages(index, 'page[size]=20').next();
        const row = newest?.find((item) => item.depositAddress === depositAddress);
        if (row) return row;
      }
      throw new NearError('quote_missing');
    },

    async askQuote(index: number, ask: QuoteAsk): Promise<v.InferOutput<typeof ServerQuote>> {
      const answer = await as(index, (authorization) => call(quoteUrl, { method: 'POST', headers: { ...JSON_TYPE, authorization }, body: JSON.stringify(ask) }, SUBMIT_TIMEOUT_MS));
      const refused = v.safeParse(ServerProblem, answer.body);
      if (answer.status >= 400) throw new NearError(refused.success ? refused.output.error : 'unavailable');
      return shaped(ServerQuote, answer);
    },

    async instruction(account: string, depositAddress: string): Promise<string> {
      const body = JSON.stringify({ type: 'swap_transfer', standard: 'raw_ed25519', signerId: account, depositAddress });
      return shaped(Unsigned, await read(`${NEAR_API}/v0/generate-intent`, { method: 'POST', headers: JSON_TYPE, body })).intent.payload;
    },

    /** Sends once. Whatever comes back, only NEAR's list decides what happened. */
    async submit(signedData: SignedText): Promise<'answered' | 'refused' | 'unknown'> {
      const init = { method: 'POST', headers: JSON_TYPE, body: JSON.stringify({ type: 'swap_transfer', signedData }) };
      const answer = await call(`${NEAR_API}/v0/submit-intent`, init, SUBMIT_TIMEOUT_MS).catch(() => null);
      if (!answer || answer.status >= 500) return 'unknown';
      return answer.status < 400 ? 'answered' : 'refused';
    },

    forget: (): void => sessions.clear(),
  };
}

