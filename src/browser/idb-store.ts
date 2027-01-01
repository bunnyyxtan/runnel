import type { Store, StoreKey } from '../core/ledger.ts';
import type { Sealed } from '../core/vault.ts';

const TABLE = 'records';

function open(name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(TABLE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('storage is busy in another tab'));
  });
}

/** Two sealed records in this browser. A write counts only when the browser says it is on disk. */
export function createIdbStore(name: string): Store {
  let database: Promise<IDBDatabase> | null = null;
  async function run<T>(mode: IDBTransactionMode, work: (table: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    database ??= open(name).catch((error: unknown) => { database = null; throw error; });
    const transaction = (await database).transaction(TABLE, mode, { durability: 'strict' });
    return new Promise((resolve, reject) => {
      const request = work(transaction.objectStore(TABLE));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error ?? new Error('not saved'));
    });
  }
  return {
    get: async (key: StoreKey) => ((await run('readonly', (table) => table.get(key))) as Sealed | undefined) ?? null,
    put: async (key: StoreKey, value: Sealed) => void (await run('readwrite', (table) => table.put(value, key))),
    clear: async () => void (await run('readwrite', (table) => table.clear())),
  };
}
