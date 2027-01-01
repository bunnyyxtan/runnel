import { type Activity, activityOf, followMoves, readAccounts, strayedAt, usdtOf } from './accounts.ts';
import { USDT } from './checks.ts';
import { addClient, cleanName, findClients } from './clients.ts';
import { createExclusive, type Desk, MAIN, ServiceError } from './desk.ts';
import { createGatherer } from './gather.ts';
import { type Client, type LedgerData, openLedger, openMoves, type PaidWallet, paidWallets, type SavedWallet, type Store } from './ledger.ts';
import { type Move, type Stage, stageOf } from './moves.ts';
import { createNear } from './near.ts';
import { sum } from './money.ts';
import { type Consent, createPayouts, type Preview } from './payout.ts';
import type { Signer, WordsProblem } from './signer.ts';
import { passwordProblem } from './vault.ts';
import { removeWallet, renameWallet, saveWallet } from './wallets.ts';

export { ServiceError } from './desk.ts';
export type { ServiceProblem } from './desk.ts';
export type { Activity } from './accounts.ts';
export type { Store } from './ledger.ts';
export type { Hint, Preview } from './payout.ts';

/** `end` destroys it together with the words inside. */
type MortalSigner = Signer & { end(): void };

export interface ServiceOptions {
  /** A fresh signer for every unlock. */
  newSigner: () => MortalSigner;
  store: Store;
  fetch: typeof fetch;
  quoteUrl: string;
  sleep: (ms: number) => Promise<void>;
  deviceNow: () => number;
}

export interface ClientView extends Client {
  readonly received: bigint;
  readonly otherCoins: readonly { asset: string; amount: bigint }[];
  /** USDT that arrived, but not in the private balance. Should always be zero. */
  readonly strayed: bigint;
}
export interface Snapshot {
  readonly phase: 'starting' | 'new' | 'locked' | 'open';
  readonly wordsChecked: boolean;
  readonly searchNeeded: boolean;
  readonly gatheringStopped: boolean;
  /** Null until NEAR has answered once. */
  readonly ready: bigint | null;
  readonly onItsWay: bigint;
  /** Moving it to the main balance did not work the last time. The app keeps trying. */
  readonly delayed: boolean;
  /** At least one figure is older than the last attempt to read it. */
  readonly checking: boolean;
  readonly offline: boolean;
  readonly clients: readonly ClientView[];
  readonly activity: readonly Activity[];
  /** Wallets this browser has paid itself, the latest first. */
  readonly paidWallets: readonly PaidWallet[];
  /** Wallets with a name, the newest first. */
  readonly wallets: readonly SavedWallet[];
  /** The payout that is not finished yet. */
  readonly payout: Move | null;
  /** `unknown`: there is no connection, so nobody can say whether NEAR has picked it up. */
  readonly payoutStage: Stage | 'unknown' | null;
}

const CLOSED: Omit<Snapshot, 'phase'> = { wordsChecked: false, searchNeeded: false, gatheringStopped: false, ready: null, onItsWay: 0n, delayed: false, checking: true, offline: false, clients: [], activity: [], paidWallets: [], wallets: [], payout: null, payoutStage: null };

interface OpenDesk extends Desk {
  readonly gatherer: ReturnType<typeof createGatherer>;
  readonly payouts: ReturnType<typeof createPayouts>;
  /** Adds and looks up clients one after the other, so that no address is given out twice. */
  readonly addressing: Desk['exclusive'];
  end(): void;
}
export type Service = ReturnType<typeof createService>;

/** The one door between the screens and everything that touches keys or money. */
export function createService({ newSigner, store, fetch, quoteUrl, sleep, deviceNow }: ServiceOptions) {
  const listeners = new Set<() => void>();
  let desk: OpenDesk | null = null;
  let snapshot: Snapshot = { ...CLOSED, phase: 'starting' };
  let reading = { checking: true, offline: false };
  let payWaiting = 0;
  let cycling: Promise<void> | null = null;
  let closing: Promise<void> = Promise.resolve();
  /** Creating, restoring and unlocking one after the other: a double tap must never make two accounts. */
  const entering = createExclusive();

  const show = (next: Snapshot): void => {
    snapshot = next;
    for (const listener of listeners) listener();
  };
  function requireStrong(password: string): void {
    if (passwordProblem(password)) throw new ServiceError('password_weak');
  }
  const opened = (): OpenDesk => {
    if (!desk) throw new ServiceError('locked');
    return desk;
  };

  function viewOf(current: OpenDesk, client: Client, activity: readonly Activity[]): ClientView {
    const received = sum(activity.filter((item) => item.clientIndex === client.index && item.asset === USDT).map((item) => item.amount));
    const otherCoins = [...(current.readings.get(client.index)?.balances ?? [])].filter(([asset, amount]) => asset !== USDT && amount > 0n).map(([asset, amount]) => ({ asset, amount }));
    return { ...client, received, otherCoins, strayed: strayedAt(current, client) };
  }

  /** Only what the owner calls and sorts them by. The address and the account behind it never change. */
  const changeClient = (index: number, change: Partial<Pick<Client, 'name' | 'archived'>>): Promise<void> =>
    opened().ledger.update((data) => ({ ...data, clients: data.clients.map((client) => (client.index === index ? { ...client, ...change } : client)) }));

  /** While a transfer is open, the client's balance may be from before or after it. The larger figure is right in both cases. */
  function waitingAt(current: OpenDesk, client: Client): bigint {
    const [moving] = openMoves(current.ledger.data).filter((move) => move.index === client.index);
    const [balance, amount] = [usdtOf(current, client.index), BigInt(moving?.amountOut ?? 0)];
    return balance > amount ? balance : amount;
  }

  function refreshView(): void {
    if (!desk) return;
    const current = desk;
    const { wordsChecked, searchNeeded, gatheringStopped, clients } = current.ledger.data;
    const activity = activityOf(current);
    const payout = openMoves(current.ledger.data, 'pay')[0] ?? null;
    show({
      phase: 'open', wordsChecked, searchNeeded, gatheringStopped, ...reading,
      ready: current.readings.has(MAIN) ? usdtOf(current, MAIN) : null,
      onItsWay: sum(clients.map((client) => waitingAt(current, client))),
      delayed: current.gatherer.isDelayed(),
      clients: clients.map((client) => viewOf(current, client, activity)),
      activity,
      paidWallets: paidWallets(current.ledger.data),
      wallets: current.ledger.data.wallets,
      payout,
      // Until the first round is through, nothing is known about it yet, so it is not called lost.
      payoutStage: payout && (reading.offline && !payout.started ? 'unknown' : stageOf(payout, reading.checking ? null : current.near.nearTime())),
    });
  }

  /** The vault is written last: without it, whatever else was saved counts as nothing. */
  async function openDesk(signer: MortalSigner, start: Partial<LedgerData> | 'saved', newPassword?: string): Promise<void> {
    const ledger = await openLedger(signer, store, start, refreshView);
    if (newPassword !== undefined) await store.put('vault', await signer.seal(newPassword));
    const near = createNear({ signer, quoteUrl, fetch, sleep, deviceNow });
    const base: Desk = { signer, near, ledger, sleep, mainAccount: await signer.accountId(MAIN), readings: new Map(), exclusive: createExclusive() };
    reading = { checking: true, offline: false };
    desk = { ...base, gatherer: createGatherer(base), payouts: createPayouts(base, () => store.get('vault')), addressing: createExclusive(), end: () => { near.forget(); signer.end(); } };
    refreshView();
  }

  /** Runs with a fresh signer, and destroys it unless an account was opened with it. */
  async function withSigner<T>(work: (signer: MortalSigner) => Promise<T>): Promise<T> {
    const signer = newSigner();
    try {
      return await work(signer);
    } finally {
      if (desk?.signer !== signer) signer.end();
    }
  }

  /** Hides everything at once. A money step that is already running may finish and be saved, then the words are destroyed. */
  function lock(): Promise<void> {
    const current = desk;
    // Nothing is open, but an account may be opening right now. Then it is locked as soon as it is there.
    if (!current) return entering(async () => (desk ? lock() : closing));
    desk = null;
    cycling = null;
    show({ ...CLOSED, phase: 'locked' });
    closing = current.exclusive(() => current.ledger.close()).finally(() => current.end());
    return closing;
  }

  async function ensureEmpty(): Promise<void> {
    await closing;
    if (desk || (await store.get('vault'))) throw new ServiceError('account_exists');
  }

  async function runCycle(current: OpenDesk): Promise<void> {
    /** A round can outlive its account's time on screen. Then its result is of no interest any more. */
    const report = (next: typeof reading): void => {
      if (desk !== current) return;
      reading = next;
      refreshView();
    };
    try {
      await followMoves(current);
      await readAccounts(current);
      report({ checking: false, offline: false });
      await current.gatherer.run(() => desk === current && payWaiting === 0);
      report({ checking: false, offline: false });
    } catch {
      report({ checking: true, offline: true });
    }
  }

  /** While the owner waits for a payout, no new transfer between the accounts begins. */
  async function aheadOfGathering<T>(step: () => Promise<T>): Promise<T> {
    payWaiting += 1;
    try {
      return await step();
    } finally {
      payWaiting -= 1;
    }
  }

  async function checkPassword(password: string): Promise<void> {
    const vault = await store.get('vault');
    if (!vault || !(await opened().signer.isPassword(password, vault))) throw new ServiceError('password_wrong');
  }

  return {
    snapshot: (): Snapshot => snapshot,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    async start(): Promise<void> {
      show({ ...CLOSED, phase: (await store.get('vault')) ? 'locked' : 'new' });
    },
    /** Makes a new account and returns its 12 words, to be shown once. */
    create: (password: string): Promise<string> => entering(async () => {
      requireStrong(password);
      await ensureEmpty();
      return withSigner(async (signer) => {
        const words = await signer.create();
        await openDesk(signer, {}, password);
        return words;
      });
    }),
    restore: (words: string, password: string): Promise<WordsProblem | null> => entering(async () => {
      requireStrong(password);
      await ensureEmpty();
      return withSigner(async (signer) => {
        const problem = await signer.restore(words);
        if (!problem) await openDesk(signer, { wordsChecked: true, searchNeeded: true }, password);
        return problem;
      });
    }),
    unlock: (password: string): Promise<boolean> => entering(async () => {
      await closing;
      if (desk) throw new ServiceError('already_open');
      const vault = await store.get('vault');
      return withSigner(async (signer) => {
        const isRight = vault !== null && (await signer.unlock(password, vault));
        if (isRight) await openDesk(signer, 'saved');
        return isRight;
      });
    }),
    /** For a forgotten password. The saved records open only with the words they were made with, so other words are noticed. */
    resetPassword: (words: string, password: string): Promise<WordsProblem | null> => entering(async () => {
      requireStrong(password);
      await closing;
      if (desk) throw new ServiceError('already_open');
      return withSigner(async (signer) => {
        const problem = await signer.restore(words);
        if (problem) return problem;
        const data = await store.get('data');
        if (!data || (await signer.openData(data)) === null) throw new ServiceError('other_account');
        await openDesk(signer, 'saved', password);
        return null;
      });
    }),
    lock,
    async revealWords(password: string): Promise<string> {
      const vault = await store.get('vault');
      const words = vault && (await opened().signer.revealWords(password, vault));
      if (!words) throw new ServiceError('password_wrong');
      return words;
    },
    async changePassword(old: string, next: string): Promise<void> {
      requireStrong(next);
      await checkPassword(old);
      await store.put('vault', await opened().signer.seal(next));
    },
    wordsWereChecked: async (): Promise<void> => opened().ledger.update((data) => ({ ...data, wordsChecked: true })),
    async removeFromDevice(password: string): Promise<void> {
      await checkPassword(password);
      const current = opened();
      if (!current.ledger.data.wordsChecked) throw new ServiceError('words_not_checked');
      await current.exclusive(async () => {
        if (openMoves(current.ledger.data).length > 0) throw new ServiceError('money_moving');
        // From here on nothing can be saved any more, and what cannot be saved is never sent.
        await current.ledger.close();
      });
      await lock();
      await store.clear();
      show({ ...CLOSED, phase: 'new' });
    },

    async addClient(name: string): Promise<Client> {
      const current = opened();
      return current.addressing(() => addClient(current, name));
    },
    renameClient: async (index: number, input: string): Promise<void> => changeClient(index, { name: cleanName(input, opened().ledger.data.clients.filter((client) => client.index !== index)) }),
    archiveClient: async (index: number, archived: boolean): Promise<void> => changeClient(index, { archived }),
    /** Returns how many addresses were left out because they were not made the way we ask for. */
    async findClients(): Promise<number> {
      const current = opened();
      return current.addressing(() => findClients(current));
    },

    saveWallet: async (input: { name: string; wallet: string }): Promise<SavedWallet> => saveWallet(opened(), input),
    renameWallet: async (id: string, name: string): Promise<void> => renameWallet(opened(), id, name),
    removeWallet: async (id: string): Promise<void> => removeWallet(opened(), id),

    preview: (wallet: string, amount: bigint | 'all'): Promise<Preview> => opened().payouts.preview(wallet, amount),
    pay: (previewId: string, consent: Consent): Promise<Move> => aheadOfGathering(() => opened().payouts.pay(previewId, consent)),
    /** Sends the open payout again, with the same signed text. */
    retryPayout: (): Promise<void> => aheadOfGathering(() => opened().payouts.retry()),

    /** After the owner has read what happened: gather again, and watch the next transfer just as closely. */
    resumeGathering: async (): Promise<void> => opened().ledger.update((data) => ({ ...data, gatheringStopped: false, proof: null })),

    /** One round of the background work: follow open moves, read balances, gather. The screens call it again and again. */
    cycle(): Promise<void> {
      if (!desk) return Promise.resolve();
      if (cycling) return cycling;
      const round = runCycle(desk).finally(() => { if (cycling === round) cycling = null; });
      cycling = round;
      return round;
    },
  };
}
