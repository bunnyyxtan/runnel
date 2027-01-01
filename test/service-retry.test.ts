import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, type Device, fails, OTHER, PASSWORD, payOut, slow, usdt, WALLET } from './helpers.ts';

const MINUTE = 60_000;
type World = ReturnType<typeof createWorld>;
const submits = (world: World): number => world.near.calls.filter((call) => call === 'POST /v0/submit-intent').length;

/** 100 USDT are ready, a payout of 40 was signed, and the connection broke before it reached NEAR. */
async function withLostPayout(amount: bigint | 'all' = usdt(40)) {
  const world = createWorld(), device = await world.ready();
  world.near.payIn((await device.service.addClient('Ana')).address, usdt(100));
  await device.service.cycle(); await device.service.cycle();
  await losePayout(world, device.service, amount);
  world.pass(MINUTE);
  await device.service.cycle();
  return { world, ...device, before: submits(world) };
}
async function losePayout(world: World, service: Device['service'], amount: bigint | 'all', consent = {}): Promise<void> {
  world.near.faults.drop = (path) => path === '/v0/submit-intent';
  await payOut(service, WALLET, amount, consent);
  delete world.near.faults.drop;
}
/** Another device of the same owner. */
async function secondDevice(world: World, words: string): Promise<Device['service']> {
  const { service } = world.device();
  await service.start();
  await service.restore(words, PASSWORD);
  await service.findClients();
  await service.cycle();
  return service;
}

test('a payout that got lost is sent again, arrives once and frees the way', slow, async () => {
  const { world, service, before } = await withLostPayout();
  assert.equal(service.snapshot().payoutStage, 'lost');
  await service.retryPayout();
  assert.equal(service.snapshot().payoutStage, 'fresh', 'just sent again');
  world.pass(10_000);
  await service.cycle();
  assert.deepEqual([service.snapshot().payout, submits(world) - before], [null, 1]);
  assert.deepEqual(world.near.paidOut, [{ wallet: WALLET, amount: usdt(40) }]);
  await payOut(service, OTHER, usdt(1));
});

test('it is not offered at once, and not while the app cannot reach NEAR', slow, async () => {
  const world = createWorld(), { service } = await world.ready();
  world.near.payIn((await service.addClient('Ana')).address, usdt(100));
  await service.cycle(); await service.cycle();
  await losePayout(world, service, usdt(40));
  await service.cycle();
  assert.equal(service.snapshot().payoutStage, 'fresh');
  world.pass(MINUTE);
  world.near.faults.drop = () => true;
  await service.cycle();
  assert.equal(service.snapshot().payoutStage, 'unknown', 'it may have arrived just before the connection broke');
  const before = submits(world);
  await assert.rejects(service.retryPayout(), fails('no_connection'));
  assert.equal(submits(world), before);
});

test('the answer got lost, but the payout is on its way: nothing is offered and nothing is sent', slow, async () => {
  const world = createWorld({ settleMs: 5 * MINUTE }), { service } = await world.ready();
  world.near.payIn((await service.addClient('Ana')).address, usdt(100));
  for (let i = 0; i < 25; i++) await service.cycle();
  assert.equal(service.snapshot().ready, usdt(100));
  world.near.faults.loseAnswer = (path) => path === '/v0/submit-intent';
  await payOut(service, WALLET, usdt(40));
  delete world.near.faults.loseAnswer;
  world.pass(MINUTE);
  const before = submits(world);
  await service.retryPayout();
  assert.equal(service.snapshot().payoutStage, 'started');
  world.near.faults.drop = () => true;
  await service.cycle();
  assert.equal(service.snapshot().payoutStage, 'started', 'once seen, it stays known without a connection');
  delete world.near.faults.drop;
  world.pass(MINUTE);
  await service.retryPayout();
  assert.equal(submits(world), before);
});

test('after unlocking, a payout that NEAR has is not called lost while the first round is still running', slow, async () => {
  const world = createWorld({ settleMs: 5 * MINUTE }), { service } = await world.ready();
  world.near.payIn((await service.addClient('Ana')).address, usdt(100));
  for (let i = 0; i < 25; i++) await service.cycle();
  world.near.faults.loseAnswer = (path) => path === '/v0/submit-intent';
  await payOut(service, WALLET, usdt(40));
  delete world.near.faults.loseAnswer;
  world.pass(MINUTE);
  await service.lock();
  assert.ok(await service.unlock(PASSWORD));
  // The list has been read, but what it says is saved only after the balances.
  const { fetch } = world.near;
  const { promise: caught, resolve: isCaught } = Promise.withResolvers<void>(), { promise: gate, resolve: letGo } = Promise.withResolvers<void>();
  world.near.fetch = (async (url: string, init?: RequestInit) => {
    if (url.endsWith('/v0/account/balances')) { isCaught(); await gate; }
    return fetch(url, init);
  }) as typeof fetch;
  const round = service.cycle();
  await caught;
  await service.renameClient(service.snapshot().clients[0]!.index, 'Anna');
  assert.equal(service.snapshot().payoutStage, 'fresh');
  letGo();
  await round;
  assert.equal(service.snapshot().payoutStage, 'started');
});

test('NEAR took the first one but its list is behind: a repeat moves nothing', slow, async () => {
  const world = createWorld(), { service } = await world.ready();
  world.near.payIn((await service.addClient('Ana')).address, usdt(100));
  await service.cycle(); await service.cycle();
  world.near.faults.listBehind = true;
  await payOut(service, WALLET, usdt(40));
  world.pass(MINUTE);
  await service.cycle();
  assert.equal(service.snapshot().payoutStage, 'lost');
  const before = submits(world);
  await service.retryPayout();
  assert.equal(submits(world), before + 1, 'the case is only tested if a second one really goes out');
  delete world.near.faults.listBehind;
  world.pass(10_000);
  await service.cycle(); await service.cycle();
  assert.equal(world.near.paidOut.length, 1);
  assert.equal(service.snapshot().ready, usdt(60) - BigInt(service.snapshot().activity[0]!.fee!));
});

test('the same, but the balance is used up: it is not sent, and the reason is said', slow, async () => {
  const world = createWorld(), { service } = await world.ready();
  world.near.payIn((await service.addClient('Ana')).address, usdt(100));
  await service.cycle(); await service.cycle();
  world.near.faults.listBehind = true;
  await payOut(service, WALLET, 'all');
  world.pass(MINUTE);
  await service.cycle();
  const before = submits(world);
  await assert.rejects(service.retryPayout(), fails('retry_uncovered'));
  assert.equal(submits(world), before);
});

test('the first one turns up after the second: paid once', slow, async () => {
  const { world, service } = await withLostPayout();
  const { signed } = service.snapshot().payout!;
  await service.retryPayout();
  await world.near.fetch('https://1click.chaindefuser.com/v0/submit-intent', { method: 'POST', body: JSON.stringify({ type: 'swap_transfer', signedData: signed }) });
  world.pass(10_000);
  await service.cycle();
  assert.equal(world.near.paidOut.length, 1);
});

test('two taps send it once', slow, async () => {
  const { world, service, before } = await withLostPayout();
  world.near.faults.listBehind = true;
  await Promise.all([service.retryPayout(), service.retryPayout()]);
  await service.retryPayout();
  assert.equal(submits(world), before + 1);
});

test('too late: nothing is offered or sent, and it stays blocked as before', slow, async () => {
  const { world, service, before } = await withLostPayout();
  world.pass(9 * MINUTE + 10_000);
  await assert.rejects(service.retryPayout(), fails('retry_closed'));
  await service.cycle();
  assert.equal(service.snapshot().payoutStage, 'late');
  assert.equal(submits(world), before);
  await assert.rejects(payOut(service, WALLET, usdt(1)), fails('payout_open'));
});

test('no entry in the list, no list, or no room to save: nothing is sent', slow, async () => {
  const { world, service, store, before } = await withLostPayout();
  world.near.faults.hideQuotes = true;
  await assert.rejects(service.retryPayout(), fails('quote_missing'));
  delete world.near.faults.hideQuotes;
  world.near.faults.drop = (path) => path === '/v0/quotes';
  await assert.rejects(service.retryPayout(), fails('no_connection'));
  delete world.near.faults.drop;
  store.fail = true;
  await assert.rejects(service.retryPayout(), fails('disk full'));
  store.fail = false;
  assert.equal(submits(world), before);
  await service.retryPayout();
  assert.equal(submits(world), before + 1, 'none of these uses up the chance');
});

test('paid from another device meanwhile: not sent again', slow, async () => {
  const { world, service, words } = await withLostPayout();
  const phone = await secondDevice(world, words);
  await payOut(phone, WALLET, usdt(40), { payAnyway: true });
  const before = submits(world);
  await assert.rejects(service.retryPayout(), fails('paid_elsewhere'), 'on its way');
  world.pass(10_000);
  await assert.rejects(service.retryPayout(), fails('paid_elsewhere'), 'arrived');
  await service.cycle();
  assert.deepEqual(service.snapshot().activity.filter((item) => item.state === 'sent').map((item) => item.id), [service.snapshot().payout!.id], 'only the own open one counts as unfinished');
  assert.deepEqual([submits(world), world.near.paidOut.length], [before, 1]);
});

test('the same amount to another wallet from another device counts as the same bill', slow, async () => {
  const { world, service, words } = await withLostPayout();
  await payOut(await secondDevice(world, words), OTHER, usdt(40), { payAnyway: true });
  await assert.rejects(service.retryPayout(), fails('paid_elsewhere'));
});

test('lost on two devices, then the older one turns up after all: the newer one is not sent again', slow, async () => {
  const { world, service, words } = await withLostPayout();
  const { signed } = service.snapshot().payout!;
  const phone = await secondDevice(world, words);
  await losePayout(world, phone, usdt(40), { payAnyway: true });
  await world.near.fetch('https://1click.chaindefuser.com/v0/submit-intent', { method: 'POST', body: JSON.stringify({ type: 'swap_transfer', signedData: signed }) });
  world.pass(MINUTE);
  await assert.rejects(phone.retryPayout(), fails('paid_elsewhere'));
  assert.equal(world.near.paidOut.length, 1);
});

test('lost on two devices: neither can pay the bill a second time', slow, async () => {
  const { world, service, words } = await withLostPayout();
  const phone = await secondDevice(world, words);
  await losePayout(world, phone, usdt(40), { payAnyway: true });
  world.pass(MINUTE);
  await Promise.allSettled([service.retryPayout(), phone.retryPayout()]);
  world.pass(MINUTE);
  await Promise.allSettled([phone.retryPayout(), service.retryPayout()]);
  world.pass(MINUTE);
  await service.cycle();
  assert.ok(world.near.paidOut.length <= 1, `paid ${world.near.paidOut.length} times`);
});

test('another payment, or one that came back, does not stand in the way', slow, async () => {
  const { world, service, words } = await withLostPayout();
  const phone = await secondDevice(world, words);
  await payOut(phone, OTHER, usdt(3), { payAnyway: true });
  world.pass(10_000);
  await phone.cycle();
  world.near.faults.status = 'REFUNDED';
  await payOut(phone, WALLET, usdt(5), { payAnyway: true });
  world.pass(10_000);
  await phone.cycle();
  delete world.near.faults.status;
  await service.retryPayout();
  world.pass(10_000);
  await service.cycle();
  assert.deepEqual(world.near.paidOut.map((paid) => paid.amount), [usdt(3), usdt(40)]);
});

test('an own attempt that was never signed does not count as another device, not even after locking', slow, async () => {
  const world = createWorld(), { service } = await world.ready();
  world.near.payIn((await service.addClient('Ana')).address, usdt(100));
  await service.cycle(); await service.cycle();
  world.near.faults.drop = (path) => path.includes('generate-intent');
  await assert.rejects(payOut(service, WALLET, usdt(40)), fails('no_connection'));
  await losePayout(world, service, usdt(40));
  world.pass(MINUTE);
  await service.lock();
  assert.ok(await service.unlock(PASSWORD));
  await service.retryPayout();
  world.pass(10_000);
  await service.cycle();
  assert.equal(world.near.paidOut.length, 1);
});

test('it still works after locking and unlocking', slow, async () => {
  const { world, service } = await withLostPayout();
  await service.lock();
  await assert.rejects(async () => service.retryPayout(), fails('locked'));
  assert.ok(await service.unlock(PASSWORD));
  await service.cycle();
  assert.equal(service.snapshot().payoutStage, 'lost');
  await service.retryPayout();
  world.pass(10_000);
  await service.cycle();
  assert.equal(world.near.paidOut.length, 1);
});

for (const [wait, state] of [[10_000, 'done'], [0, 'sent']] as const) {
  test(`a payout that turns out to be ${state === 'done' ? 'finished' : 'on its way'} while it is being tried again is not sent`, slow, async () => {
    const { world, service, before } = await withLostPayout();
    const { signed } = service.snapshot().payout!;
    const { fetch } = world.near;
    // The list was read, the balance is asked for: now the first one turns up, and a round of background work sees it.
    world.near.fetch = (async (url: string, init?: RequestInit) => {
      if (!url.endsWith('/v0/account/balances')) return fetch(url, init);
      world.near.fetch = fetch;
      const balances = await fetch(url, init);
      await fetch('https://1click.chaindefuser.com/v0/submit-intent', { method: 'POST', body: JSON.stringify({ type: 'swap_transfer', signedData: signed }) });
      world.pass(wait);
      await service.cycle();
      return balances;
    }) as typeof fetch;
    await service.retryPayout();
    assert.equal(submits(world), before + 1, 'only the one that turned up');
    assert.equal(service.snapshot().activity[0]!.state, state);
  });
}

test('a slow round of background work does not reopen a payout that is finished', slow, async () => {
  const world = createWorld({ settleMs: 20_000 }), { service } = await world.ready();
  world.near.payIn((await service.addClient('Ana')).address, usdt(100));
  for (let i = 0; i < 6; i++) await service.cycle();
  world.near.faults.loseAnswer = (path) => path === '/v0/submit-intent';
  await payOut(service, WALLET, usdt(40));
  delete world.near.faults.loseAnswer;
  // The round reads "being worked on" and then waits for a balance, while the owner's own try sees that it is finished.
  const { fetch } = world.near;
  const { promise: caught, resolve: isCaught } = Promise.withResolvers<void>(), { promise: gate, resolve: letGo } = Promise.withResolvers<void>();
  world.near.fetch = (async (url: string, init?: RequestInit) => {
    if (!url.endsWith('/v0/account/balances')) return fetch(url, init);
    world.near.fetch = fetch;
    isCaught();
    await gate;
    return fetch(url, init);
  }) as typeof fetch;
  const round = service.cycle();
  await caught;
  world.pass(MINUTE);
  await service.retryPayout();
  assert.equal(service.snapshot().payout, null);
  const seen: unknown[] = [];
  service.subscribe(() => seen.push(service.snapshot().payout));
  letGo();
  await round;
  assert.deepEqual(seen.filter(Boolean), []);
});

test('a lost move from a client to the balance is sent again by itself, and the others go on', slow, async () => {
  const world = createWorld(), { service } = await world.ready();
  const [ana, ben] = [await service.addClient('Ana'), await service.addClient('Ben')];
  world.near.payIn(ana.address, usdt(10));
  world.near.payIn(ben.address, usdt(20));
  world.near.faults.drop = (path) => path === '/v0/submit-intent';
  await service.cycle();
  delete world.near.faults.drop;
  for (let i = 0; i < 8; i++) await service.cycle();
  assert.deepEqual([service.snapshot().ready, service.snapshot().onItsWay], [usdt(30), 0n]);
  assert.equal(submits(world), 2);
  assert.equal(service.snapshot().gatheringStopped, false);
});

test('a move that NEAR took is not sent again when only its list is behind', slow, async () => {
  const world = createWorld(), { service } = await world.ready();
  world.near.payIn((await service.addClient('Ana')).address, usdt(10));
  world.near.faults.listBehind = true;
  for (let i = 0; i < 6; i++) await service.cycle();
  assert.equal(submits(world), 1);
});
