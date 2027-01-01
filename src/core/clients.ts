import { type Desk, inParallel, ServiceError } from './desk.ts';
import type { Client } from './ledger.ts';
import { NearError } from './near.ts';

const MAX_NAME = 40;
const EMPTY_ACCOUNTS_TO_STOP = 10;
const LOOK_UPS_AT_ONCE = 8;
const FIND_TRIES = 5;

type Found = NonNullable<Awaited<ReturnType<Desk['near']['permanentAddress']>>>;

const toClient = (index: number, account: string, name: string, found: Found): Client => ({ index, account, name, address: found.address, inbox: found.inbox, since: found.createdAt });
const isUnsound = (error: unknown): boolean => error instanceof NearError && error.problem === 'address_unsound';
const byIndex = (a: Client, b: Client): number => a.index - b.index;

/** `taken`: what already has a name. */
export function cleanName(input: string, taken: readonly { readonly name: string }[]): string {
  const name = input.trim().replace(/\s+/g, ' ').slice(0, MAX_NAME);
  if (!name) throw new ServiceError('name_empty');
  if (taken.some((one) => one.name.toLowerCase() === name.toLowerCase())) throw new ServiceError('name_taken');
  return name;
}

/** Asks for a new permanent address and reads it back from NEAR itself. Our server's answer is never shown to anybody. */
async function createAddress(desk: Desk, index: number, account: string): Promise<Found> {
  const refusal = await desk.near.askQuote(index, { kind: 'address', account }).then(() => null, (error: unknown) => error);
  for (let i = 0; i < FIND_TRIES; i++) {
    const found = await desk.near.permanentAddress(index);
    if (found) return found;
    if (refusal) throw refusal;
    await desk.sleep(1000);
  }
  throw new NearError('quote_missing');
}

export async function addClient(desk: Desk, input: string): Promise<Client> {
  const { ledger, near, signer } = desk;
  if (!ledger.data.wordsChecked) throw new ServiceError('words_not_checked');
  if (ledger.data.searchNeeded) throw new ServiceError('search_needed');
  const name = cleanName(input, ledger.data.clients);

  for (;;) {
    const { reserved, clients, skipped } = ledger.data;
    const index = reserved ?? Math.max(0, ...clients.map((client) => client.index), ...skipped) + 1;
    const account = await signer.accountId(index);
    try {
      const existing = await near.permanentAddress(index);
      if (existing && reserved === null) {
        // Made on another device. It belongs to another client, so it must never be handed out again.
        await ledger.update((data) => ({ ...data, clients: [...data.clients, toClient(index, account, `Client ${index}`, existing)] }));
        continue;
      }
      if (reserved === null) await ledger.update((data) => ({ ...data, reserved: index }));
      const client = toClient(index, account, name, existing ?? (await createAddress(desk, index, account)));
      await ledger.update((data) => ({ ...data, reserved: null, clients: [...data.clients, client] }));
      return client;
    } catch (error) {
      if (isUnsound(error)) await ledger.update((data) => ({ ...data, reserved: null, skipped: [...data.skipped, index] }));
      throw error;
    }
  }
}

/** After restoring from words: looks up account after account. A failed look-up stops the search, it never counts as "nobody there". Returns how many addresses had to be left out. */
export async function findClients(desk: Desk): Promise<number> {
  const { ledger, near, signer } = desk;
  const found = new Map(ledger.data.clients.map((client) => [client.index, client]));
  const skipped = new Set(ledger.data.skipped);
  const lastUsed = (): number => Math.max(0, ...found.keys(), ...skipped);
  for (let start = 1; start <= lastUsed() + EMPTY_ACCOUNTS_TO_STOP; start += LOOK_UPS_AT_ONCE) {
    const batch = Array.from({ length: LOOK_UPS_AT_ONCE }, (_, i) => start + i).filter((index) => !found.has(index));
    await inParallel(batch, LOOK_UPS_AT_ONCE, async (index) => {
      try {
        const address = await near.permanentAddress(index);
        if (address) found.set(index, toClient(index, await signer.accountId(index), `Client ${index}`, address));
      } catch (error) {
        if (!isUnsound(error)) throw error;
        skipped.add(index);
      }
    });
  }
  await ledger.update((data) => ({ ...data, searchNeeded: false, skipped: [...skipped], clients: [...found.values()].sort(byIndex) }));
  return skipped.size;
}
