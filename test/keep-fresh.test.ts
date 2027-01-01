import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keepFresh } from '../src/app/keep-fresh.ts';
import type { Service, Snapshot } from '../src/core/service.ts';

const tick = (): Promise<void> => new Promise((done) => setTimeout(done, 5));

test('a round that is still busy with the last session does not hold up the first look after unlocking', async () => {
  Object.assign(globalThis, { document: Object.assign(new EventTarget(), { hidden: false }), addEventListener: () => {} });
  const rounds: (() => void)[] = [];
  let snapshot = { phase: 'open', payout: null, onItsWay: 0n, clients: [] } as unknown as Snapshot;
  let tell = (): void => {};
  keepFresh({
    snapshot: () => snapshot,
    subscribe: (listener: () => void) => { tell = listener; return () => {}; },
    cycle: () => new Promise<void>((done) => rounds.push(done)),
  } as unknown as Service);
  const change = (phase: 'open' | 'locked'): void => { snapshot = { ...snapshot, phase }; tell(); };

  assert.equal(rounds.length, 1);
  change('locked');
  change('open');
  assert.equal(rounds.length, 2, 'the new session looks at once');
  rounds[0]!();
  await tick();
  change('open');
  assert.equal(rounds.length, 2, 'the end of the old round starts nothing');
  change('locked');
});
