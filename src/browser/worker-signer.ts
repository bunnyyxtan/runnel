import workerUrl from './signer.worker.ts?worker&url';
import { CheckError } from '../core/checks.ts';
import { ServiceError } from '../core/desk.ts';
import type { Signer } from '../core/signer.ts';
import type { WorkerAnswer, WorkerCall } from './signer.worker.ts';

interface ScriptUrlPolicy {
  createScriptURL(url: string): string;
}
declare global {
  interface Window {
    trustedTypes?: { createPolicy(name: string, rules: ScriptUrlPolicy): ScriptUrlPolicy };
  }
}

// The page's rules forbid starting any script by address. This is the one exception, and it knows one address.
const policy: ScriptUrlPolicy = window.trustedTypes?.createPolicy('app', {
  createScriptURL(url) {
    if (url !== workerUrl) throw new TypeError('script not allowed');
    return url;
  },
}) ?? { createScriptURL: (url) => url };

const METHODS = ['create', 'restore', 'seal', 'unlock', 'revealWords', 'isPassword', 'accountId', 'signIn', 'signTransfer', 'sealData', 'openData'] as const satisfies readonly (keyof Signer)[];

/** Starts a fresh worker. Ending it destroys the words inside. */
export function startWorkerSigner(): Signer & { end(): void } {
  const worker = new Worker(policy.createScriptURL(workerUrl), { type: 'module' });
  const waiting = new Map<number, { resolve: (value: never) => void; reject: (error: Error) => void }>();
  let lastId = 0;
  let isOver = false;

  /** A worker that has ended never answers. So every open and every later call has to fail here. */
  const end = (): void => {
    isOver = true;
    worker.terminate();
    for (const { reject } of waiting.values()) reject(new ServiceError('locked'));
    waiting.clear();
  };
  worker.addEventListener('message', ({ data }: MessageEvent<WorkerAnswer>) => {
    const call = waiting.get(data.id);
    waiting.delete(data.id);
    if (data.ok) call?.resolve(data.value as never);
    else call?.reject(data.refused ? new CheckError(data.refused) : new Error(data.message));
  });
  worker.addEventListener('error', end);

  const call = (method: keyof Signer) => (...args: unknown[]): Promise<unknown> =>
    new Promise((resolve, reject) => {
      if (isOver) return reject(new ServiceError('locked'));
      lastId += 1;
      waiting.set(lastId, { resolve, reject });
      worker.postMessage({ id: lastId, method, args } satisfies WorkerCall);
    });

  const signer = Object.fromEntries(METHODS.map((method) => [method, call(method)])) as unknown as Signer;
  return { ...signer, end };
}
