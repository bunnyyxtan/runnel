import { useRef, useState } from 'react';
import { explain } from './text.ts';

/** Runs one thing at a time and keeps the message of the last failure. */
export function useAction<Args extends unknown[]>(work: (...args: Args) => Promise<void>) {
  const running = useRef(false);
  const [state, setState] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });

  async function run(...args: Args): Promise<void> {
    if (running.current) return;
    running.current = true;
    setState({ busy: true, error: null });
    let error: string | null = null;
    try {
      await work(...args);
    } catch (reason) {
      error = explain(reason);
    }
    running.current = false;
    setState({ busy: false, error });
  }
  return { ...state, run, clear: () => setState((now) => ({ ...now, error: null })) };
}
