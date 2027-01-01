import { createRoot } from 'react-dom/client';
import './app.css';
import { createLiveService } from '../browser/live.ts';
import { createOneTab } from '../browser/one-tab.ts';
import { App } from './App.tsx';
import { autoLock } from './auto-lock.ts';
import { keepFresh } from './keep-fresh.ts';
import { CannotStart, OtherTab } from './screens/Start.tsx';

const root = createRoot(document.getElementById('root')!);
const service = createLiveService();
const tab = createOneTab('client-addresses', async () => {
  await service.lock();
  showOtherTab();
});

const showOtherTab = (): void => root.render(<OtherTab takeOver={async () => (await tab.askOther()) && openHere()} />);

async function openHere(): Promise<true> {
  try {
    await service.start();
    root.render(<App service={service} />);
  } catch (error) {
    root.render(<CannotStart error={error} />);
  }
  return true;
}

if (await tab.take()) await openHere();
else showOtherTab();
keepFresh(service);
autoLock(service);

// Asks the browser once not to clear the saved account when space gets short.
const stop = service.subscribe(() => {
  if (service.snapshot().phase !== 'open') return;
  stop();
  void navigator.storage?.persist?.();
});
