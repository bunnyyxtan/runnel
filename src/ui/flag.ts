import { useSyncExternalStore } from 'react';

/** A yes or no that the screens follow. It lives as long as the page, and nothing of it is saved. */
export function createFlag() {
  let value = false;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set(next: boolean): void {
      if (next === value) return;
      value = next;
      for (const listener of listeners) listener();
    },
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
export type Flag = ReturnType<typeof createFlag>;
export const useFlag = (flag: Flag): boolean => useSyncExternalStore(flag.subscribe, flag.get);

/** For people who use the app where others can look at the screen. */
export const amountsHidden = createFlag();
