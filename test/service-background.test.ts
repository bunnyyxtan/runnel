import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, fails, PASSWORD, payOut, slow, usdt, WALLET } from './helpers.ts';

const OTHER_COIN = 'nep141:wrap.near';
const tick = (): Promise<void> => new Promise((done) => setTimeout(done, 1));
const makePublic = (body: Record<string, unknown>): Record<string, unknown> => (body.recipientType === 'CONFIDENTIAL_INTENTS' && body.swapType === 'EXACT_INPUT' ? { ...body, recipientType: 'INTENTS' } : body);

test('two clients added at the same moment never share an address', slow, async () => {
  const { service } = await createWorld().ready();
  const [ana, ben] = await Promise.all([service.addClient('Ana'), service.addClient('Ben')]);
  assert.notEqual(ana.address, ben.address);
  assert.deepEqual(service.snapshot().clients.map((client) => [client.index, client.name]), [[1, 'Ana'], [2, 'Ben']]);
});

/** A round of background work that is still waiting for a transfer while the app was locked and unlocked again. */
async function outlivingRound() {
  const world = createWorld(), { service } = await world.ready();
  world.near.payIn((await service.addClient('Ana')).address, usdt(10));
  let isOver = false;
  const { caught, letGo } = world.holdNextWait();
  const old = service.cycle();
  void old.then(() => { isOver = true; });
  await caught;
  assert.ok(world.near.calls.includes('POST /v0/submit-intent'));
  await service.lock();
  assert.ok(await service.unlock(PASSWORD));
  assert.equal(isOver, false, 'the old round must still be waiting, or the test proves nothing');
  return { service, old, letGo };
}

test('a round that outlives a lock does not hold up the next one', slow, async () => {
  const { service, old, letGo } = await outlivingRound();
  assert.notEqual(service.cycle(), old);
  await service.cycle(); await service.cycle();
  assert.deepEqual([service.snapshot().ready, service.snapshot().checking, service.snapshot().offline], [usdt(10), false, false]);
  letGo();
  await old;
});

test('a round that outlives a lock does not speak for the next one', slow, async () => {
  const { service, old, letGo } = await outlivingRound();
  letGo();
  await old;
  assert.deepEqual([service.snapshot().checking, service.snapshot().ready], [true, null]);
});

test('while a transfer is unfinished nothing else is gathered, so a leak stays at one client', slow, async () => {
  const world = createWorld(), { service } = await world.ready();
  const clients = [await service.addClient('Ana'), await service.addClient('Ben'), await service.addClient('Cleo')];
  for (const client of clients) world.near.payIn(client.address, usdt(10));
  world.near.faults.hostileQuote = makePublic;
  world.near.faults.status = 'PROCESSING';
  const submitted = (): number => world.near.calls.filter((call) => call.includes('submit')).length;
  for (let i = 0; i < 4; i++) await service.cycle();
  assert.deepEqual([submitted(), service.snapshot().gatheringStopped], [1, false], 'slow is not yet a reason to accuse anybody');
});

test('money on its way never disappears from the screen', slow, async () => {
  const world = createWorld({ settleMs: 40_000 }), { service } = await world.ready();
  const ana = await service.addClient('Ana');
  world.near.payIn(ana.address, usdt(10));
  const seen: string[] = [];
  service.subscribe(() => {
    const { ready, onItsWay, clients, activity } = service.snapshot();
    seen.push([(ready ?? 0n) + onItsWay, clients[0]?.received, activity.length].join(' '));
  });
  for (let i = 0; i < 5; i++) await service.cycle();
  const first = seen.indexOf(`${usdt(10)} ${usdt(10)} 1`);
  assert.ok(first >= 0);
  assert.deepEqual([...new Set(seen.slice(first))], [`${usdt(10)} ${usdt(10)} 1`]);
  assert.deepEqual([service.snapshot().ready, service.snapshot().onItsWay], [usdt(10), 0n]);
});

test('a payment that NEAR lists late still shows up, although the balance does not change again', slow, async () => {
  const world = createWorld(), { service } = await world.ready();
  const ana = await service.addClient('Ana');
  world.near.payIn(ana.address, 5n, OTHER_COIN);
  world.near.faults.hideQuotes = true;
  await service.cycle();
  assert.equal(service.snapshot().activity.length, 0);
  world.near.faults.hideQuotes = false;
  world.pass(61_000);
  await service.cycle();
  assert.equal(service.snapshot().activity.length, 1);
});

test('a long history is read to the end', slow, async () => {
  const world = createWorld(), { service } = await world.ready();
  const ana = await service.addClient('Ana');
  for (let i = 0; i < 120; i++) world.near.payIn(ana.address, usdt(1));
  await service.cycle();
  assert.equal(service.snapshot().clients[0]?.received, usdt(120));
});

test('a payment that came back does not hide a leak', slow, async () => {
  const world = createWorld({ pace: 100 }), { service } = await world.ready();
  const ana = await service.addClient('Ana');
  world.near.payIn(ana.address, usdt(100));
  await service.cycle(); await service.cycle();
  world.near.payIn(ana.address, usdt(5));
  world.near.faults.hostileQuote = makePublic;
  const submitted = (): number => world.near.calls.filter((call) => call.includes('submit')).length;
  const before = submitted(), cycling = service.cycle();
  while (submitted() === before) await tick();
  world.pass(6000);
  await payOut(service, WALLET, usdt(6));
  world.near.faults.status = 'REFUNDED';
  await cycling;
  world.pass(6000);
  await service.cycle(); await service.cycle();
  assert.equal(service.snapshot().activity.find((item) => item.type === 'out')?.state, 'returned');
  assert.equal(service.snapshot().gatheringStopped, true);
});

test('a payment made on another device is not mistaken for a leak', slow, async () => {
  const world = createWorld({ pace: 100, settleMs: 20_000 }), { service, words } = await world.ready();
  const ana = await service.addClient('Ana');
  world.near.payIn(ana.address, usdt(100));
  for (let i = 0; i < 4; i++) await service.cycle();
  const phone = world.device().service;
  await phone.start();
  await phone.restore(words, PASSWORD);
  await payOut(phone, WALLET, usdt(1));
  world.pass(30_000);
  await phone.cycle();
  const preview = await phone.preview(WALLET, usdt(40));
  assert.equal(preview.newWallet, false);
  world.near.payIn(ana.address, usdt(5));
  const submitted = (): number => world.near.calls.filter((call) => call.includes('submit')).length;
  const before = submitted(), cycling = service.cycle();
  while (submitted() === before) await tick();
  await phone.pay(preview.id, {});
  await cycling;
  for (let i = 0; i < 4; i++) await service.cycle();
  assert.equal(service.snapshot().ready, usdt(64) - 2n * 10005062567120998n);
  assert.equal(service.snapshot().gatheringStopped, false);
  assert.equal(service.snapshot().onItsWay, 0n);
});

test('after an attempt that was never signed, the next one is not called a payment from another device', slow, async () => {
  const world = createWorld(), { service } = await world.ready();
  world.near.payIn((await service.addClient('Ana')).address, usdt(100));
  await service.cycle(); await service.cycle();
  world.near.faults.drop = (path) => path.includes('generate-intent');
  await assert.rejects(payOut(service, WALLET, usdt(40)), fails('no_connection'));
  delete world.near.faults.drop;
  assert.equal((await payOut(service, WALLET, usdt(40))).state, 'sent');
});

test('removing from the device waits for every open transfer, not only for payouts', slow, async () => {
  const world = createWorld(), { service, store } = await world.ready();
  world.near.payIn((await service.addClient('Ana')).address, usdt(10));
  world.near.faults.status = 'PROCESSING';
  await service.cycle();
  await assert.rejects(service.removeFromDevice(PASSWORD), fails('money_moving'));
  assert.ok(store.records.has('vault'));
});

test('a weak password is refused before anything is stored', slow, async () => {
  const world = createWorld(), { service, store } = world.device();
  await service.start();
  await assert.rejects(service.create('short'), fails('password_weak'));
  await assert.rejects(service.restore('one two', 'password12345'), fails('password_weak'));
  assert.equal(store.records.size, 0);
  const ready = await world.ready();
  await assert.rejects(ready.service.changePassword(PASSWORD, ''), fails('password_weak'));
});

test('an account whose words were never written down cannot be removed', slow, async () => {
  const { service, store } = createWorld().device();
  await service.start();
  await service.create(PASSWORD);
  await assert.rejects(service.removeFromDevice(PASSWORD), fails('words_not_checked'));
  assert.ok(store.records.has('vault'));
});

test('if the disk is full while an account is made, nothing half-made stays behind', slow, async () => {
  const { service, store } = createWorld().device(), { put } = store;
  await service.start();
  store.put = async (key, value) => { if (key === 'data') throw new Error('disk full'); return put.call(store, key, value); };
  await assert.rejects(service.create(PASSWORD), fails('disk full'));
  store.put = put;
  assert.equal(store.records.has('vault'), false);
  assert.equal((await service.create(PASSWORD)).split(' ').length, 12);
});
