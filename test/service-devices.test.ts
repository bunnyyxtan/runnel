import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, fails, PASSWORD, payOut, slow, usdt, WALLET } from './helpers.ts';

test('restore on another device: clients come back, an open payout elsewhere is not paid again', slow, async () => {
  const world = createWorld(), first = await world.ready();
  const ana = await first.service.addClient('Ana'), ben = await first.service.addClient('Ben');
  world.near.payIn(ana.address, usdt(100));
  await first.service.cycle(); await first.service.cycle();
  world.near.faults.drop = (path) => path === '/v0/submit-intent';
  await payOut(first.service, WALLET, usdt(40));
  delete world.near.faults.drop;

  const second = world.device().service;
  await second.start();
  assert.deepEqual(await second.restore('one two three', PASSWORD), { ok: false, problem: 'length', count: 3 });
  assert.equal(await second.restore(first.words, PASSWORD), null);
  await second.findClients();
  assert.deepEqual(second.snapshot().clients.map((client) => client.address), [ana.address, ben.address]);
  assert.deepEqual(second.snapshot().clients.map((client) => client.name), ['Client 1', 'Client 2']);
  await second.cycle();
  await assert.rejects(payOut(second, WALLET, usdt(40)), fails('maybe_paid_elsewhere'));
  await assert.rejects(payOut(second, WALLET, usdt(10)), fails('maybe_paid_elsewhere'));
  assert.equal((await payOut(second, WALLET, usdt(40), { payAnyway: true })).state, 'sent');
});

test('two devices never give two clients the same address', slow, async () => {
  const world = createWorld(), laptop = await world.ready();
  await laptop.service.addClient('Ana');
  const phone = world.device().service;
  await phone.start();
  await phone.restore(laptop.words, PASSWORD);
  await phone.findClients();
  const onLaptop = await laptop.service.addClient('Ben'), onPhone = await phone.addClient('Cleo');
  assert.notEqual(onLaptop.address, onPhone.address);
  assert.deepEqual(phone.snapshot().clients.map((client) => client.name), ['Client 1', 'Client 2', 'Cleo']);
});

test('a failed look-up while restoring is never taken for "no client"', slow, async () => {
  const world = createWorld(), first = await world.ready();
  await first.service.addClient('Ana');
  const phone = world.device().service;
  await phone.start();
  await phone.restore(first.words, PASSWORD);
  world.near.faults.drop = (path) => path === '/v0/quotes';
  await assert.rejects(phone.findClients(), fails('no_connection'));
  assert.equal(phone.snapshot().searchNeeded, true);
  delete world.near.faults.drop;
  await assert.rejects(phone.addClient('Ben'), fails('search_needed'));
  await phone.findClients();
  assert.equal(phone.snapshot().searchNeeded, false);
  assert.equal(phone.snapshot().clients.length, 1);
});

test('creating an address when the answer gets lost gives the same address on the next try', slow, async () => {
  const world = createWorld(), { service } = await world.ready();
  world.near.faults.loseAnswer = (path) => path === '/v0/quote';
  const ana = await service.addClient('Ana');
  delete world.near.faults.loseAnswer;
  assert.match(ana.address, /^0x/);
  assert.notEqual((await service.addClient('Ben')).address, ana.address);
});

test('lock, wrong password, unlock, nothing readable on disk', slow, async () => {
  const world = createWorld(), { service, store } = await world.ready();
  await service.addClient('Zebulon');
  service.lock();
  assert.equal(service.snapshot().phase, 'locked');
  assert.deepEqual(service.snapshot().clients, []);
  assert.equal(await service.unlock('not the password'), false);
  assert.equal(await service.unlock(PASSWORD), true);
  assert.equal(service.snapshot().clients[0]!.name, 'Zebulon');
  for (const record of store.records.values()) assert.ok(!Buffer.from(record.data).includes('Zebulon'));
});

test('removing from the device is refused while a payout is open', slow, async () => {
  const world = createWorld(), { service, store } = await world.ready();
  world.near.payIn((await service.addClient('Ana')).address, usdt(100));
  await service.cycle(); await service.cycle();
  await payOut(service, WALLET, usdt(40));
  await assert.rejects(service.removeFromDevice(PASSWORD), fails('money_moving'));
  world.pass(10_000);
  await service.cycle();
  await assert.rejects(service.removeFromDevice('wrong password'), fails('password_wrong'));
  await service.removeFromDevice(PASSWORD);
  assert.equal(store.records.size, 0);
  assert.equal(service.snapshot().phase, 'new');
});

test('a forgotten password: the 12 words set a new one and keep the clients; other words change nothing', slow, async () => {
  const world = createWorld(), { service, words } = await world.ready();
  await service.addClient('Ana');
  await service.lock();
  const other = await world.ready();
  await assert.rejects(service.resetPassword(other.words, 'a new password'), fails('other_account'));
  assert.equal(service.snapshot().phase, 'locked');
  assert.deepEqual(await service.resetPassword('one two three', 'a new password'), { ok: false, problem: 'length', count: 3 });
  assert.equal(await service.resetPassword(words, 'a new password'), null);
  assert.deepEqual(service.snapshot().clients.map((client) => client.name), ['Ana']);
  await service.lock();
  assert.equal(await service.unlock(PASSWORD), false);
  assert.ok(await service.unlock('a new password'));
});
