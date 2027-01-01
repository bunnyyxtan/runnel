import { ed25519 } from '@noble/curves/ed25519.js';
import { randomBytes } from '@noble/hashes/utils.js';
import { TREASURY, USDT } from '../core/checks.ts';
import { fromBase58, fromBase64, toBase64, toHex, toUtf8 } from '../core/encoding.ts';
import { checksummed } from '../core/wallet-address.ts';

const SALT = '252812b3';
const FEE = 10005062567120998n;
const DAY_MS = 24 * 3600_000;
const SESSION_MS = 900_000;

type Body = Record<string, unknown>;
interface Quote {
  body: Body;
  owner: string;
  row: Body;
  amountIn: bigint;
  amountOut: bigint;
  dueAt?: number;
}
interface Account {
  private: Map<string, bigint>;
  public: Map<string, bigint>;
}
/** Faults for the tests. Each one happens until it is removed again. */
export interface Faults {
  /** The request never arrives. */
  drop?: (path: string) => boolean;
  /** NEAR does the work, but the answer gets lost. */
  loseAnswer?: (path: string) => boolean;
  /** What a hacked quote server would ask for instead. */
  hostileQuote?: (body: Body) => Body;
  hostileInstruction?: (text: string) => string;
  hideQuotes?: boolean;
  /** Money has moved, but the list does not show it yet. */
  listBehind?: boolean;
  status?: string;
}
export interface FakeOptions {
  now: () => number;
  partnerKey: string;
  settleMs?: number;
}

const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const readSignature = (text: string): Uint8Array => fromBase58(text.replace('ed25519:', ''));

/** A stand-in for NEAR's payment service with the same web addresses and answers. It checks signatures, balances, nonces and deadlines for real. */
export function createFakeNear({ now, partnerKey, settleMs = 5000 }: FakeOptions) {
  const accounts = new Map<string, Account>();
  const sessions = new Map<string, { id: string; until: number }>();
  const quotes = new Map<string, Quote>();
  const usedNonces = new Set<string>();
  const paidOut: { wallet: string; amount: bigint }[] = [];
  const calls: string[] = [];
  const faults: Faults = {};
  const newId = (): string => toHex(randomBytes(32));
  const stamp = (): string => new Date(now()).toISOString();
  const problem = (status: number, message: string): Response => json({ message, statusCode: status, timestamp: stamp() }, status);

  function account(id: string): Account {
    const known = accounts.get(id) ?? { private: new Map(), public: new Map() };
    accounts.set(id, known);
    return known;
  }
  const add = (balances: Map<string, bigint>, asset: string, amount: bigint): void => void balances.set(asset, (balances.get(asset) ?? 0n) + amount);

  function settleDue(): void {
    for (const quote of quotes.values()) {
      if (quote.dueAt === undefined || quote.dueAt > now()) continue;
      const { body, amountOut } = quote;
      delete quote.dueAt;
      if (faults.status) {
        quote.row.status = faults.status;
        if (faults.status === 'REFUNDED') add(account(String(body.refundTo)).private, String(body.originAsset), quote.amountIn);
        continue;
      }
      quote.row.status = 'SUCCESS';
      const recipient = String(body.recipient);
      if (body.recipientType === 'DESTINATION_CHAIN') {
        paidOut.push({ wallet: recipient, amount: amountOut });
        quote.row.destinationChainTxHashes = ['0x' + newId()];
      } else add(account(recipient)[body.recipientType === 'INTENTS' ? 'public' : 'private'], String(body.destinationAsset), amountOut);
    }
  }

  function owner(headers: Headers): string | null {
    const session = sessions.get(headers.get('authorization')?.replace('Bearer ', '') ?? '');
    return session && session.until > now() ? session.id : null;
  }

  function verified(signedData: Body): Body | null {
    const payload = String(signedData.payload);
    const message = JSON.parse(payload) as Body;
    const key = readSignature(String(signedData.public_key));
    const sound = toHex(key) === message.signer_id && ed25519.verify(readSignature(String(signedData.signature)), toUtf8(payload), key);
    return sound && Date.parse(String(message.deadline)) > now() ? message : null;
  }

  const routes: Record<string, (body: Body, headers: Headers, query: URLSearchParams) => Response> = {
    'POST /v0/auth/authenticate'({ signedData }) {
      const message = verified(signedData as Body);
      const nonce = message && toHex(fromBase64(String(message.nonce)));
      if (!message || message.verifying_contract !== 'intents.near' || !nonce?.startsWith('5628f6c600' + SALT) || nonce.length !== 64) return problem(401, 'Invalid signature');
      const [accessToken, refreshToken] = [`access-${newId()}`, `refresh-${newId()}`];
      sessions.set(accessToken, { id: String(message.signer_id), until: now() + SESSION_MS });
      sessions.set(refreshToken, { id: String(message.signer_id), until: now() + 7 * DAY_MS });
      return json({ accessToken, refreshToken, expiresIn: SESSION_MS / 1000, refreshExpiresIn: 604800 }, 201);
    },
    'POST /v0/auth/refresh'({ refreshToken }) {
      const session = sessions.get(String(refreshToken));
      if (!session || session.until <= now()) return problem(401, 'Invalid refresh token');
      const accessToken = `access-${newId()}`;
      sessions.set(accessToken, { id: session.id, until: now() + SESSION_MS });
      return json({ accessToken, expiresIn: SESSION_MS / 1000 }, 201);
    },
    'GET /v0/account/balances'(_body, headers) {
      const id = owner(headers);
      if (!id) return problem(401, 'Invalid token');
      return json({ balances: [...account(id).private].filter(([, amount]) => amount > 0n).map(([tokenId, amount]) => ({ tokenId, available: amount.toString(), source: 'private' })) });
    },
    'GET /v0/quotes'(_body, headers, query) {
      const id = owner(headers);
      if (!id) return problem(401, 'Invalid token');
      const size = Number(query.get('page[size]') ?? 20), start = Number(query.get('page[after]') ?? 0);
      const kind = query.get('filter[swapType]');
      const rows = faults.hideQuotes ? [] : [...quotes.values()].reverse().filter((quote) => quote.owner === id && (!kind || quote.body.swapType === kind));
      const next = start + size < rows.length ? `/v0/quotes?page[size]=${size}&page[after]=${start + size}` : null;
      return json({ data: rows.slice(start, start + size).map((quote) => ({ type: 'quotes', id: 'x', attributes: faults.listBehind ? { ...quote.row, status: 'PENDING_DEPOSIT', destinationChainTxHashes: [] } : quote.row })), links: { next }, meta: { timestamp: stamp() } });
    },
    'POST /v0/quote'(asked, headers) {
      const id = owner(headers);
      if (!id || headers.get('x-api-key') !== partnerKey) return problem(401, 'Invalid token');
      const body = faults.hostileQuote?.(asked) ?? asked;
      const depositAddress = newId();
      const row: Body = {
        status: 'PENDING_DEPOSIT', confidentiality: 'basic', createdAt: stamp(), depositAddress, depositMemo: null, originAsset: body.originAsset, destinationAsset: body.destinationAsset,
        recipient: body.recipient, refundTo: body.refundTo, amountIn: '0', amountOut: '0', appFees: body.appFees ?? [], destinationChainTxHashes: [], requestDeadline: body.deadline,
      };
      if (body.swapType === 'ANY_INPUT') {
        if ([...quotes.values()].some((quote) => quote.owner === id && quote.body.swapType === 'ANY_INPUT')) return problem(400, 'Quote already exists');
        const address = checksummed('0x' + newId().slice(0, 40));
        row.chainDepositAddresses = ['eth', 'bsc', 'base'].map((blockchain) => ({ blockchain, address }));
        quotes.set(depositAddress, { body, owner: id, row, amountIn: 0n, amountOut: 0n });
        return json({ quote: { depositAddress, amountIn: '0', amountOut: '0', chainDepositAddresses: row.chainDepositAddresses } }, 201);
      }
      const chain = body.recipientType === 'DESTINATION_CHAIN';
      if (!(chain ? /^0x[0-9a-fA-F]{40}$/ : /^([0-9a-f]{64}|0x[0-9a-f]{40})$/).test(String(body.recipient))) return problem(400, 'recipient is not valid');
      const amount = BigInt(String(body.amount)), fee = chain ? FEE : 0n;
      const cut = (body.appFees as { fee: number }[] | undefined)?.reduce((sum, item) => sum + BigInt(item.fee), 0n) ?? 0n;
      const amountIn = body.swapType === 'EXACT_OUTPUT' ? amount + fee : amount;
      const amountOut = body.swapType === 'EXACT_OUTPUT' ? amount : amount - fee - (amount * cut) / 10000n;
      if (amountOut <= 0n) return problem(400, 'Amount is too low for bridge, try at least 0');
      const figures = { amountIn: amountIn.toString(), amountOut: amountOut.toString() };
      if (body.dry) return json({ quote: { ...figures, withdrawFee: fee.toString() } }, 201);
      quotes.set(depositAddress, { body, owner: id, row: { ...row, ...figures }, amountIn, amountOut });
      return json({ quote: { ...figures, depositAddress } }, 201);
    },
    'POST /v0/generate-intent'({ signerId, depositAddress }) {
      const quote = quotes.get(String(depositAddress));
      if (!quote) return problem(404, 'Quote not found');
      const payload = JSON.stringify({
        verifying_contract: 'intents.far', signer_id: signerId, deadline: new Date(now() + 3 * DAY_MS).toISOString(), nonce: toBase64(randomBytes(32)),
        intents: [{ intent: 'transfer', receiver_id: depositAddress, tokens: { [`imt:${TREASURY}:${String(quote.body.originAsset)}`]: quote.amountIn.toString() } }],
      });
      return json({ intent: { standard: 'raw_ed25519', payload: faults.hostileInstruction?.(payload) ?? payload }, correlationId: 'x' }, 201);
    },
    'POST /v0/submit-intent'({ signedData }) {
      const message = verified(signedData as Body);
      const transfer = (message?.intents as { receiver_id: string; tokens: Record<string, string> }[] | undefined)?.[0];
      if (!message || !transfer || message.verifying_contract !== 'intents.far') return problem(400, 'Invalid signature');
      // Seen with real money: a repeat is answered like the first time, but nothing moves.
      if (usedNonces.has(String(message.nonce))) return json({ intentHash: newId(), correlationId: 'x' }, 201);
      const [[coin, amount] = ['', '0']] = Object.entries(transfer.tokens);
      const asset = coin.replace(`imt:${TREASURY}:`, '');
      const balances = account(String(message.signer_id)).private;
      if ((balances.get(asset) ?? 0n) < BigInt(amount)) return problem(400, 'insufficient balance');
      usedNonces.add(String(message.nonce));
      add(balances, asset, -BigInt(amount));
      const quote = quotes.get(transfer.receiver_id);
      if (quote) Object.assign(quote, { dueAt: now() + settleMs }).row.status = 'PROCESSING';
      return json({ intentHash: newId(), correlationId: 'x' }, 201);
    },
  };

  async function fakeFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
    const url = new URL(String(input));
    const route = `${init.method ?? 'GET'} ${url.pathname}`;
    settleDue();
    if (faults.drop?.(url.pathname)) throw new TypeError('fetch failed');
    calls.push(route);
    if (url.hostname.includes('rpc')) return json({ jsonrpc: '2.0', result: { result: [...toUtf8(`"${SALT}"`)] } });
    const answer = routes[route]?.(init.body ? (JSON.parse(String(init.body)) as Body) : {}, new Headers(init.headers), url.searchParams) ?? problem(404, 'Not found');
    if (faults.loseAnswer?.(url.pathname)) throw new TypeError('connection lost');
    return answer;
  }

  return {
    fetch: fakeFetch as typeof fetch,
    faults,
    calls,
    paidOut,
    privateBalance: (id: string, asset = USDT): bigint => account(id).private.get(asset) ?? 0n,
    /** A client pays into a permanent address. */
    payIn(address: string, amount: bigint, asset = USDT): void {
      const inbox = [...quotes.values()].find((quote) => (quote.row.chainDepositAddresses as { address: string }[] | undefined)?.some((item) => item.address.toLowerCase() === address.toLowerCase()));
      if (!inbox) throw new Error('nobody has this address');
      add(account(inbox.owner)[inbox.body.recipientType === 'INTENTS' ? 'public' : 'private'], asset, amount);
      const depositAddress = newId();
      const text = amount.toString();
      quotes.set(depositAddress, {
        body: { swapType: 'EXACT_INPUT' }, owner: inbox.owner, amountIn: amount, amountOut: amount,
        row: { ...inbox.row, chainDepositAddresses: undefined, depositAddress, refundTo: inbox.row.depositAddress, originAsset: asset, destinationAsset: asset, amountIn: text, amountOut: text, status: 'SUCCESS', createdAt: stamp(), requestDeadline: stamp() },
      });
    },
  };
}
export type FakeNear = ReturnType<typeof createFakeNear>;
