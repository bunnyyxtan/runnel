import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, fails, PASSWORD, slow, usdt, WALLET } from './helpers.ts';

test('an archived client still pays into the balance, and their address and name stay taken', slow, async () => {
  const world = createWorld(), { service } = await world.ready();
  const ana = await service.addClient('Ana'), ben = await service.addClient('Ben');
  await service.archiveClient(ana.index, true);
  world.near.payIn(ana.address, usdt(300)); world.near.payIn(ben.address, usdt(200));
  await service.cycle(); await service.cycle();
  const { ready, onItsWay, activity, clients } = service.snapshot();
  assert.deepEqual([ready, onItsWay], [usdt(500), 0n]);
  assert.deepEqual(activity.map((item) => item.clientName).sort(), ['Ana', 'Ben']);
  assert.deepEqual(clients.map((client) => [client.name, Boolean(client.archived), client.received]), [['Ana', true, usdt(300)], ['Ben', false, usdt(200)]]);
  await assert.rejects(service.preview(ana.address, usdt(1)), fails('wallet_refused'));
  await assert.rejects(service.addClient('ana'), fails('name_taken'));
  assert.equal((await service.addClient('Cleo')).index, 3, 'no account number is given out twice');
  assert.equal((await service.preview(WALLET, usdt(450))).receives, usdt(450), 'their money can be sent');
});

test('a client stays archived through a new name, a lock and a search, until they are brought back', slow, async () => {
  const world = createWorld(), { service } = await world.ready();
  const ana = await service.addClient('Ana');
  const isArchived = (): boolean => Boolean(service.snapshot().clients[0]!.archived);
  await service.archiveClient(ana.index, true);
  await service.renameClient(ana.index, 'Anna');
  assert.equal(isArchived(), true);
  await service.lock();
  await assert.rejects(service.archiveClient(ana.index, false), fails('locked'));
  await service.unlock(PASSWORD);
  await service.findClients();
  assert.deepEqual([service.snapshot().clients.length, service.snapshot().clients[0]!.name, isArchived()], [1, 'Anna', true]);
  await service.archiveClient(ana.index, false);
  assert.equal(isArchived(), false);
  assert.deepEqual({ ...service.snapshot().clients[0]!, name: 'Ana', archived: undefined }, { ...ana, archived: undefined, received: 0n, otherCoins: [], strayed: 0n }, 'nothing else about them has changed');
});

test('what went wrong at an archived address is still reported', slow, async () => {
  const world = createWorld(), { service } = await world.ready();
  world.near.faults.hostileQuote = (body) => (body.swapType === 'ANY_INPUT' ? { ...body, recipientType: 'INTENTS' } : body);
  const ana = await service.addClient('Ana');
  await service.archiveClient(ana.index, true);
  world.near.payIn(ana.address, usdt(7));
  world.near.payIn(ana.address, 7n, 'nep141:base-usdc.example');
  for (let i = 0; i < 3; i++) await service.cycle();
  world.pass(11 * 60_000);
  await service.cycle();
  assert.equal(service.snapshot().clients[0]!.strayed, usdt(7));
});
