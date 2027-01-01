import { CheckError } from '../core/checks.ts';
import { createSigner, type Signer } from '../core/signer.ts';

/** The only place where the recovery words live. The page sends a method name and gets an answer, never a key. */
export interface WorkerCall {
  id: number;
  method: keyof Signer;
  args: unknown[];
}
export type WorkerAnswer = { id: number; ok: true; value: unknown } | { id: number; ok: false; message: string; refused?: CheckError['code'] };

const signer = createSigner();

self.addEventListener('message', ({ data }: MessageEvent<WorkerCall>) => {
  const { id, method, args } = data;
  const answer = (message: WorkerAnswer): void => self.postMessage(message);
  const work = Object.hasOwn(signer, method) ? (signer[method] as (...args: unknown[]) => Promise<unknown>) : () => Promise.reject(new Error('unknown method'));
  work(...args).then(
    (value) => answer({ id, ok: true, value }),
    (error: unknown) => answer({ id, ok: false, message: error instanceof Error ? error.message : 'failed', ...(error instanceof CheckError ? { refused: error.code } : {}) }),
  );
});
