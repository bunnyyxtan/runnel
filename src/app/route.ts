import { useSyncExternalStore } from 'react';

const listen = (changed: () => void): (() => void) => {
  addEventListener('hashchange', changed);
  return () => removeEventListener('hashchange', changed);
};
const read = (): string => location.hash.replace(/^#\/?/, '');

/** The page is in the part of the address after "#", which browsers never send to a server. */
export function useRoute(): readonly string[] {
  return useSyncExternalStore(listen, read).split('/').filter(Boolean);
}
export const go = (path: string): void => void (location.hash = `#/${path}`);
