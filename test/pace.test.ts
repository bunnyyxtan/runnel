import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPace } from '../src/site/pace.ts';

type Pace = ReturnType<typeof createPace>;
/** Lets pictures pass until `seconds` are over. `cost` says how long one takes at this sharpness. False as soon as the water has to rest. */
function run(pace: Pace, seconds: number, cost: (quality: number) => number): boolean {
  for (let ms = 0; ms < seconds * 1000;) {
    const took = cost(pace.quality);
    if (!pace.goesOn(took)) return false;
    ms += took;
  }
  return true;
}
const cap = (ms: number) => () => ms;

test('a quick device keeps the sharpest water', () => {
  for (const ms of [8.3, 16.7]) {
    const pace = createPace();
    assert.equal(run(pace, 60, cap(ms)), true);
    assert.equal(pace.quality, 1);
  }
});

test('a browser that only allows 30 or 20 pictures a second keeps sharp, moving water', () => {
  for (const ms of [33.3, 50]) {
    const pace = createPace();
    assert.equal(run(pace, 120, cap(ms)), true, `${ms} ms`);
    assert.equal(pace.quality, 1, `${ms} ms`);
  }
});

test('a weak graphics card gets a smaller picture, as far as that helps', () => {
  const pace = createPace();
  assert.equal(run(pace, 60, (quality) => 4 + 36 * quality * quality), true);
  assert.ok(pace.quality < 1 && pace.quality > 0.45, String(pace.quality));
  const mixed = createPace();
  assert.equal(run(mixed, 120, (quality) => (quality === 1 ? 100 : 50)), true);
  assert.ok(Math.abs(mixed.quality - 0.72) < 0.001, 'only the step that did not help is taken back');
});

test('a device that is too slow at every size rests', () => {
  assert.equal(run(createPace(), 60, cap(90)), false);
  assert.equal(run(createPace(), 60, (quality) => 30 + 150 * quality), false);
  assert.equal(run(createPace(0.6, true), 60, cap(90)), false);
});

test('after somebody has pressed Play, only they stop the water', () => {
  const pace = createPace();
  assert.equal(run(pace, 60, cap(90)), false);
  pace.insist();
  assert.equal(run(pace, 120, cap(90)), true);
});

test('one hiccup does not stop or blur anything', () => {
  const pace = createPace();
  assert.equal(run(pace, 10, cap(16.7)), true);
  for (let i = 0; i < 4; i++) assert.equal(pace.goesOn(900), true);
  assert.equal(run(pace, 10, cap(16.7)), true);
  assert.equal(pace.quality, 1);
});

test('without a graphics card the picture stays at its small size', () => {
  const pace = createPace(0.6, true);
  assert.equal(run(pace, 60, cap(40)), true);
  assert.equal(pace.quality, 0.6);
});
