import type { Service } from '../core/service.ts';
import { createFlag } from '../ui/flag.ts';

export const IDLE_LIMIT_MS = 5 * 60_000;
export const WARN_BEFORE_MS = 30_000;
const LOOK_EVERY_MS = 5000;

/** The app is about to lock itself. */
export const lockIsNear = createFlag();
/** The last lock was not the owner's own. */
export const lockedItself = createFlag();

/** Locks after five minutes without a touch, a key or a scroll. Also looks when the page comes back, because sleeping devices stop timers. */
export function autoLock(service: Service): void {
  let lastUse = Date.now();
  const look = (): void => {
    const isOpen = service.snapshot().phase === 'open';
    const idle = Date.now() - lastUse;
    lockIsNear.set(isOpen && idle >= IDLE_LIMIT_MS - WARN_BEFORE_MS && idle < IDLE_LIMIT_MS);
    // Less than nothing means that somebody set the clock back. Then nobody knows how long it was.
    if (idle < IDLE_LIMIT_MS && idle > -LOOK_EVERY_MS) return;
    if (isOpen) lockedItself.set(true);
    void service.lock();
  };
  for (const type of ['pointerdown', 'click', 'keydown', 'wheel', 'touchmove']) {
    addEventListener(type, () => {
      look();
      lastUse = Date.now();
      // Not as soon as a finger touches: the warning would be gone, and the tap would press what lies under it.
      if (type === 'click' || type === 'keydown') lockIsNear.set(false);
    }, { passive: true, capture: true });
  }
  document.addEventListener('visibilitychange', look);
  service.subscribe(() => { if (service.snapshot().phase === 'open') lockedItself.set(false); });
  setInterval(look, LOOK_EVERY_MS);
}
