import { useEffect, useRef, useState } from 'react';
import type { ClientView } from '../core/service.ts';
import { DEMO_NOTE, useDemo } from './demo-context.ts';

const COPIED_MS = 6000;

/** What became of the last try. It names the client: an address in the wrong hands connects two clients. */
export interface Copied { readonly index: number; readonly isDone: boolean; readonly text: string }

export interface Copying { readonly copied: Copied | null; readonly copy: (client: ClientView) => Promise<void> }

/** The only way in the app to copy an address, so that the demo can never hand out one. Once per page: the clipboard holds one address, so only one may be called copied. */
export function useCopyAddress(): Copying {
  const isDemo = useDemo() !== null;
  const [copied, setCopied] = useState<Copied | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  async function copy({ index, name, address }: ClientView): Promise<void> {
    const isDone = await navigator.clipboard.writeText(isDemo ? DEMO_NOTE : address).then(() => true, () => false);
    clearTimeout(timer.current);
    const done = isDemo ? 'Copied a note instead of the demo address' : `Address for ${name} copied`;
    const refused = isDemo ? 'This browser did not allow copying.' : `This browser did not allow copying. Select the address on the page of ${name} and copy it by hand.`;
    setCopied({ index, isDone, text: isDone ? done : refused });
    if (isDone) timer.current = setTimeout(() => setCopied(null), COPIED_MS);
  }
  return { copied, copy };
}
