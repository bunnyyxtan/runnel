// Checks our code against the real NEAR service with a fresh account that holds nothing. Moves no money and submits nothing.
// Needs NEAR_INTENTS_KEY in the environment.   node scripts/live-check.ts
import assert from 'node:assert/strict';
import { createApi } from '../server/api.ts';
import { USDT } from '../src/core/checks.ts';
import { UNIT } from '../src/core/money.ts';
import { createNear } from '../src/core/near.ts';
import { createService, type Store } from '../src/core/service.ts';
import { createSigner } from '../src/core/signer.ts';
import type { Sealed } from '../src/core/vault.ts';

const ORIGIN = 'http://localhost';
const PASSWORD = 'throwaway live check';
const WALLET = '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed';
const logs: string[] = [];
const api = createApi({ partnerKey: process.env.NEAR_INTENTS_KEY, appOrigin: ORIGIN, allow: async () => true, clientKey: () => '', place: () => ({}), log: (line) => void logs.push(line) });
const throughServer = ((url: string, init: RequestInit) => (url.startsWith(ORIGIN) ? api(new Request(url, { ...init, headers: { ...(init.headers as object), origin: ORIGIN } })) : fetch(url, init))) as typeof fetch;
const parts = { fetch: throughServer, quoteUrl: `${ORIGIN}/api/quote`, sleep: (ms: number) => new Promise<void>((done) => setTimeout(done, ms)), deviceNow: Date.now };
const memory = (): Store => {
  const records = new Map<string, Sealed>();
  return { get: async (key) => records.get(key) ?? null, put: async (key, value) => void records.set(key, value), clear: async () => records.clear() };
};
const device = () => createService({ ...parts, store: memory(), newSigner: () => ({ ...createSigner(), end: () => {} }) });

let last = Date.now();
const step = (name: string): void => {
  console.log(`ok ${name} (${Date.now() - last} ms)`);
  last = Date.now();
};

const first = device();
await first.start();
const words = await first.create(PASSWORD);
await first.wordsWereChecked();
const client = await first.addClient('Live check');
assert.match(client.address, /^0x[0-9a-fA-F]{40}$/);
step('sign-in and a permanent address, read back from NEAR');
await first.cycle();
assert.deepEqual([first.snapshot().ready, first.snapshot().checking], [0n, false]);
step('balances and lists of both accounts');
const second = device();
await second.start();
await second.restore(words, PASSWORD);
await second.findClients();
assert.deepEqual(second.snapshot().clients.map((item) => item.address), [client.address]);
step('restore from words finds the same client');

const signer = createSigner();
await signer.restore(words);
const near = createNear({ ...parts, signer });
const account = await signer.accountId(0);
const amount = 250n * UNIT;
const preview = await near.askQuote(0, { kind: 'pay', from: account, wallet: WALLET, amount: amount.toString(), exact: 'receive', preview: true });
assert.equal(BigInt(preview.amountOut), amount);
const { depositAddress } = await near.askQuote(0, { kind: 'pay', from: account, wallet: WALLET, amount: amount.toString(), exact: 'receive', preview: false });
const row = await near.findQuote(0, depositAddress!);
const text = await near.instruction(account, row.depositAddress);
const terms = { kind: 'pay', from: account, to: WALLET, asset: USDT, maxIn: BigInt(preview.amountIn) + UNIT / 100n, minOut: amount } as const;
const { deadline } = await signer.signTransfer(0, terms, row, text, near.now());
await assert.rejects(signer.signTransfer(0, { ...terms, to: '0xfB6916095ca1df60bB79Ce92cE3Ea74c37c5d359' }, row, text, near.now()));
step(`exact payout quote passes every check, fee ${Number(BigInt(preview.amountIn) - amount) / 1e18}, instruction valid ${Math.round((deadline - near.now()) / 3600_000)} h (signed here, never sent)`);
console.log(logs.join('\n'));
