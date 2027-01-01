import { createFakeNear, type FakeNear } from '../src/demo/fake-near.ts';
import { createService, type Service, ServiceError, type Store } from '../src/core/service.ts';
import { createSigner, type Signer } from '../src/core/signer.ts';
import type { Sealed } from '../src/core/vault.ts';
import { createApi } from '../server/api.ts';

export const PASSWORD = 'blue tram at noon';
export const WALLET = '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed';
export const OTHER = '0xfB6916095ca1df60bB79Ce92cE3Ea74c37c5d359';
export const usdt = (amount: number): bigint => BigInt(Math.round(amount * 1e6)) * 10n ** 12n;

export function memoryStore(): Store & { records: Map<string, Sealed>; fail: boolean } {
  const records = new Map<string, Sealed>();
  return {
    records,
    fail: false,
    get: async (key) => records.get(key) ?? null,
    async put(key, value) {
      if (this.fail) throw new Error('disk full');
      records.set(key, value);
    },
    clear: async () => records.clear(),
  };
}

type MemoryStore = ReturnType<typeof memoryStore>;
interface DeviceOptions {
  store?: MemoryStore;
  clockError?: number;
  serverAnswer?: (answer: Response) => Promise<Response>;
}
export interface Device {
  service: Service;
  store: MemoryStore;
}

/** Behaves like the key worker: after `end` it is gone and refuses everything. */
function mortalSigner(): Signer & { end(): void } {
  let isOver = false;
  const methods = Object.entries(createSigner()).map(([name, method]) => [name, async (...args: never[]) => {
    if (isOver) throw new ServiceError('locked');
    return (method as (...args: never[]) => unknown)(...args);
  }]);
  return { ...(Object.fromEntries(methods) as Signer), end: () => { isOver = true; } };
}

/** One world: a fake NEAR, our real server code, and as many devices as a test needs. Time only moves when the app waits. With `pace`, waiting really takes time (that many times faster), so that things can overlap. */
export function createWorld({ pace, settleMs }: { pace?: number; settleMs?: number } = {}) {
  let time = Date.parse('2026-12-28T10:00:00Z');
  let gate: Promise<void> | undefined;
  let held = 0;
  /** Everything that left the app: address and content of each request. */
  const sent: string[] = [];
  const near: FakeNear = createFakeNear({ now: () => time, partnerKey: 'test-key', ...(settleMs ? { settleMs } : {}) });
  const api = createApi({ partnerKey: 'test-key', appOrigin: 'https://app.test', allow: async () => true, clientKey: () => '', place: () => ({}), log: () => {}, upstream: near.fetch, now: () => time });

  function device({ store = memoryStore(), clockError = 0, serverAnswer }: DeviceOptions = {}): Device {
    const fetchAll = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      sent.push(`${url} ${JSON.stringify(init?.headers ?? {})} ${String(init?.body ?? '')}`);
      if (!url.startsWith('https://app.test')) return near.fetch(url, init);
      if (near.faults.drop?.('/api/quote')) throw new TypeError('fetch failed');
      const answer = await api(new Request(url, { ...init, headers: { ...Object.fromEntries(new Headers(init?.headers)), origin: 'https://app.test' } }));
      return serverAnswer ? serverAnswer(answer) : answer;
    }) as typeof fetch;
    const service = createService({ newSigner: mortalSigner, store, fetch: fetchAll, quoteUrl: 'https://app.test/api/quote', sleep: async (ms) => { if (gate) { held++; await gate; } else if (pace) await new Promise((done) => setTimeout(done, ms / pace)); time += ms; }, deviceNow: () => time + clockError });
    return { service, store };
  }
  /** A device with an account that is ready for clients. */
  async function ready(options: DeviceOptions = {}): Promise<Device & { words: string }> {
    const made = device(options);
    await made.service.start();
    const words = await made.service.create(PASSWORD);
    await made.service.wordsWereChecked();
    return { ...made, words };
  }
  /** From now on, whatever waits keeps waiting until it is let go. `caught` resolves when something waits; later waits are normal again. */
  function holdNextWait(): { caught: Promise<void>; letGo: () => void } {
    const { promise, resolve } = Promise.withResolvers<void>();
    const before = held;
    gate = promise;
    const caught = (async () => {
      while (held === before) await new Promise((done) => setTimeout(done, 1));
      gate = undefined;
    })();
    return { caught, letGo: resolve };
  }
  return { near, sent, device, ready, holdNextWait, now: (): number => time, pass: (ms: number): void => void (time += ms) };
}

/** Matches an error by its code, whichever part of the app threw it. */
export const fails = (code: string) => (error: unknown): boolean =>
  error instanceof Error && [error.message, (error as { code?: string }).code, (error as { problem?: string }).problem].some((text) => text === code || text === `refused to sign: ${code}`);
export const payOut = async (service: Service, wallet: string, amount: bigint | 'all', consent = {}) => service.pay((await service.preview(wallet, amount)).id, { password: PASSWORD, ...consent });
export const slow = { timeout: 60_000 };
