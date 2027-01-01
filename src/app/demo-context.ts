import { createContext, use } from 'react';

/** What the QR code, copying and sharing give out in the demo. Nobody has the keys to a demo address, so money sent there would be lost. */
export const DEMO_NOTE = 'This address is from a demo. Do not send money.';
interface Demo {
  /** The password of the pretend account. */
  password: string;
  /** A wallet to try sending to. It gets pretend money only. */
  wallet: string;
}
/** Null in the real app. */
export const DemoContext = createContext<Demo | null>(null);
export const useDemo = (): Demo | null => use(DemoContext);
