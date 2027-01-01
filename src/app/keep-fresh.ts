import type { Service } from '../core/service.ts';

const BUSY_GAP_MS = 4000;
const QUIET_GAP_MS = 15_000;

/** Looks for news while the page is visible: often when money is moving, seldom when nothing happens. */
export function keepFresh(service: Service): void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let isRunning = false;
  let session = 0;

  async function round(): Promise<void> {
    if (isRunning) return;
    clearTimeout(timer);
    if (document.hidden || service.snapshot().phase !== 'open') return;
    isRunning = true;
    const mine = session;
    await service.cycle();
    if (mine !== session) return;
    isRunning = false;
    const { payout, onItsWay } = service.snapshot();
    timer = setTimeout(() => void round(), payout || onItsWay > 0n ? BUSY_GAP_MS : QUIET_GAP_MS);
  }

  let last = service.snapshot();
  service.subscribe(() => {
    const now = service.snapshot();
    const hasNews = (now.phase === 'open' && last.phase !== 'open') || (now.payout !== null && last.payout === null) || now.clients.length > last.clients.length;
    if (last.phase === 'open' && now.phase !== 'open') {
      // Whatever still runs belongs to the account that was just locked.
      session += 1;
      isRunning = false;
      clearTimeout(timer);
    }
    last = now;
    if (hasNews) void round();
  });
  document.addEventListener('visibilitychange', () => void round());
  addEventListener('online', () => void round());
  void round();
}
