const HANDOVER_PATIENCE_MS = 5000;

export interface OneTab {
  /** Resolves with true when this tab may work. */
  take(): Promise<boolean>;
  /** Asks the other tab to finish, lock and let go. Never takes the place by force: two writers could lose a payment. */
  askOther(): Promise<boolean>;
}

/** Only one tab at a time may hold the open account. */
export function createOneTab(name: string, letGo: () => Promise<void>): OneTab {
  const channel = new BroadcastChannel(name);
  let release: (() => void) | null = null;

  const request = (options: LockOptions): Promise<boolean> =>
    new Promise((resolve) => {
      navigator.locks
        .request(name, options, (lock) => {
          resolve(lock !== null);
          return lock ? new Promise<void>((done) => { release = done; }) : undefined;
        })
        .catch(() => resolve(false));
    });

  channel.addEventListener('message', async () => {
    if (!release) return;
    await letGo();
    // Two requests can arrive at once. The first one has already let go.
    release?.();
    release = null;
  });

  return {
    take: () => (release ? Promise.resolve(true) : request({ ifAvailable: true })),
    askOther() {
      channel.postMessage('please let go');
      return request({ signal: AbortSignal.timeout(HANDOVER_PATIENCE_MS) });
    },
  };
}
