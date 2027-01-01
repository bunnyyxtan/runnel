import { createApi } from '../../server/api.ts';
import { startWorkerSigner } from '../browser/worker-signer.ts';
import { UNIT } from '../core/money.ts';
import { createService, type Service, type Store } from '../core/service.ts';
import type { Sealed } from '../core/vault.ts';
import { createFakeNear } from './fake-near.ts';

export const DEMO_PASSWORD = 'demo password';
/** An example from the standard for address capitals (EIP-55). Not paid before, so the demo shows the password step too. */
export const DEMO_WALLET = '0xfB6916095ca1df60bB79Ce92cE3Ea74c37c5d359';
const ORIGIN = 'https://demo.invalid';
const PARTNER_KEY = 'demo';
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const OLD_WALLET = '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed';
const SAVED_WALLET = '0xdbF03B407c01E7cD3CBea99509d93f8DDDC8C6FB';

export interface DemoWorld {
  service: Service;
  /** Somebody pays into one of the addresses. */
  payIn(address: string, amount: bigint): void;
}

function memoryStore(): Store {
  const records = new Map<string, Sealed>();
  return { get: async (key) => records.get(key) ?? null, put: async (key, value) => void records.set(key, value), clear: async () => records.clear() };
}

/** Browsers do not let a page set "origin" on a Request, so our server code gets an object with the same parts. */
const asRequest = (url: string, init: RequestInit): Request =>
  ({ url, method: init.method, headers: new Headers({ ...(init.headers as Record<string, string>), origin: ORIGIN }), body: new Response(init.body ?? null).body }) as Request;

/** The real app, the real key worker and our real server code. Only NEAR and the money are pretend, and nothing leaves this page. */
export async function createDemoWorld(): Promise<DemoWorld> {
  let shift = -6 * DAY;
  let isPreparing = true;
  const now = (): number => Date.now() + shift;
  const near = createFakeNear({ now, partnerKey: PARTNER_KEY });
  const api = createApi({ partnerKey: PARTNER_KEY, appOrigin: ORIGIN, allow: async () => true, clientKey: () => '', place: () => ({}), log: () => {}, upstream: near.fetch, now });
  const service = createService({
    newSigner: startWorkerSigner,
    store: memoryStore(),
    fetch: ((url: string, init: RequestInit = {}) => (url.startsWith(ORIGIN) ? api(asRequest(url, init)) : near.fetch(url, init))) as typeof fetch,
    quoteUrl: `${ORIGIN}/api/quote`,
    sleep: async (ms) => {
      if (isPreparing) shift += ms;
      else await new Promise((done) => setTimeout(done, ms));
    },
    deviceNow: now,
  });
  const settle = async (): Promise<void> => {
    await service.cycle();
    await service.cycle();
  };
  const jumpTo = (time: number): void => void (shift = time);

  // A week of history, made the same way a real week would be.
  await service.start();
  await service.create(DEMO_PASSWORD);
  await service.wordsWereChecked();
  const okafor = await service.addClient('Okafor & Sons');
  near.payIn(okafor.address, 450n * UNIT);
  await settle();
  jumpTo(-4 * DAY);
  await service.saveWallet({ name: 'Landlord', wallet: OLD_WALLET });
  await service.pay((await service.preview(OLD_WALLET, 200n * UNIT)).id, { password: DEMO_PASSWORD });
  jumpTo(-4 * DAY + MINUTE);
  const nord = await service.addClient('Studio Nord');
  jumpTo(-DAY);
  near.payIn(nord.address, 2310n * UNIT);
  await settle();
  jumpTo(-40 * MINUTE);
  const ana = await service.addClient('Ana Duarte');
  near.payIn(ana.address, 1200n * UNIT);
  await settle();
  await service.saveWallet({ name: 'My exchange', wallet: SAVED_WALLET });
  isPreparing = false;
  jumpTo(0);
  await service.cycle();
  return { service, payIn: near.payIn };
}
