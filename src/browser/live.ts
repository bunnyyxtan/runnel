import { createService, type Service } from '../core/service.ts';
import { createIdbStore } from './idb-store.ts';
import { startWorkerSigner } from './worker-signer.ts';

/** The real thing: keys in a worker, records in this browser, money at NEAR. */
export const createLiveService = (): Service =>
  createService({
    newSigner: startWorkerSigner,
    store: createIdbStore('client-addresses'),
    fetch: (input, init) => fetch(input, init),
    quoteUrl: '/api/quote',
    sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
    deviceNow: Date.now,
  });
