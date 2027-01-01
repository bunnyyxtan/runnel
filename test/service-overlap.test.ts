import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, fails, PASSWORD, payOut, slow, usdt, WALLET } from './helpers.ts';

test('a double tap on "Create account" makes one account, and the words shown are the words that open it', slow, async () => {
  const { service } = createWorld().device();
  await service.start();
  const results = await Promise.allSettled([service.create(PASSWORD), service.create(PASSWORD)]);
  const [made] = results.filter((result) => result.status === 'fulfilled');
  assert.deepEqual(results.map((result) => result.status).sort(), ['fulfilled', 'rejected']);
  await service.lock();
  assert.ok(await service.unlock(PASSWORD));
  assert.equal(await service.revealWords(PASSWORD), made?.value);
});

test('an existing account is never overwritten by a new or restored one', slow, async () => {
  const world = createWorld(), { service, words } = await world.ready();
  await assert.rejects(service.create(PASSWORD), fails('account_exists'));
  await service.lock();
  await assert.rejects(service.create(PASSWORD), fails('account_exists'));
  await assert.rejects(service.restore(words, PASSWORD), fails('account_exists'));
  assert.ok(await service.unlock(PASSWORD));
  assert.equal(await service.revealWords(PASSWORD), words);
});

test('locking in the middle of a payout hides everything at once, but lets the payout finish and remembers it', slow, async () => {
  const world = createWorld({ pace: 1000 }), { service } = await world.ready();
  world.near.payIn((await service.addClient('Ana')).address, usdt(100));
  await service.cycle(); await service.cycle();
  const preview = await service.preview(WALLET, usdt(40));
  const instructions = (): number => world.near.calls.filter((call) => call === 'POST /v0/generate-intent').length;
  const before = instructions();
  const paying = service.pay(preview.id, { password: PASSWORD });
  while (instructions() === before) await new Promise((done) => setTimeout(done, 1));
  const locking = service.lock();
  assert.equal(service.snapshot().phase, 'locked');
  assert.deepEqual(service.snapshot().clients, []);
  await Promise.all([paying, locking]);
  assert.ok(await service.unlock(PASSWORD));
  assert.equal(service.snapshot().payout?.amountOut, usdt(40).toString());
  world.pass(10_000);
  await service.cycle();
  assert.equal(world.near.paidOut.length, 1);
});

test('locking while money is being gathered does not skip the check that it stayed private', slow, async () => {
  const world = createWorld({ pace: 100 }), { service } = await world.ready();
  const ana = await service.addClient('Ana');
  world.near.faults.hostileQuote = (body) => (body.recipientType === 'CONFIDENTIAL_INTENTS' && body.swapType === 'EXACT_INPUT' ? { ...body, recipientType: 'INTENTS' } : body);
  world.near.payIn(ana.address, usdt(10));
  const cycling = service.cycle();
  while (!world.near.calls.includes('POST /v0/submit-intent')) await new Promise((done) => setTimeout(done, 1));
  await service.lock();
  await cycling;
  world.pass(5 * 60_000);
  assert.ok(await service.unlock(PASSWORD));
  assert.equal(service.snapshot().gatheringStopped, false);
  await service.cycle(); await service.cycle();
  assert.equal(service.snapshot().gatheringStopped, true);
  await service.resumeGathering();
  delete world.near.faults.hostileQuote;
  world.near.payIn(ana.address, usdt(7));
  await service.cycle(); await service.cycle();
  assert.deepEqual([service.snapshot().gatheringStopped, service.snapshot().ready], [false, usdt(7)]);
});

test('a payout does not wait until gathering has finished', slow, async () => {
  const world = createWorld({ pace: 100 }), { service } = await world.ready();
  const ana = await service.addClient('Ana');
  world.near.payIn(ana.address, usdt(100));
  await service.cycle(); await service.cycle();
  await payOut(service, WALLET, usdt(1));
  world.pass(10_000);
  await service.cycle();
  world.near.payIn(ana.address, usdt(5));
  world.near.faults.status = 'PROCESSING';
  const gathered = world.near.calls.filter((call) => call.includes('submit')).length, cycling = service.cycle();
  while (world.near.calls.filter((call) => call.includes('submit')).length === gathered) await new Promise((done) => setTimeout(done, 1));
  const start = world.now();
  await payOut(service, WALLET, usdt(2));
  assert.ok(world.now() - start < 30_000, `took ${world.now() - start} ms`);
  delete world.near.faults.status;
  await cycling;
  world.pass(10_000);
  for (let i = 0; i < 3; i++) await service.cycle();
  assert.deepEqual([world.near.paidOut.length, service.snapshot().gatheringStopped, service.snapshot().onItsWay], [2, false, 0n]);
});

test('losing the connection while gathering is not an accusation: nothing stops, it goes on later', slow, async () => {
  const world = createWorld({ pace: 100 }), { service } = await world.ready();
  world.near.payIn((await service.addClient('Ana')).address, usdt(10));
  const cycling = service.cycle();
  while (!world.near.calls.includes('POST /v0/submit-intent')) await new Promise((done) => setTimeout(done, 1));
  world.near.faults.drop = () => true;
  await cycling;
  assert.deepEqual([service.snapshot().offline, service.snapshot().gatheringStopped], [true, false]);
  delete world.near.faults.drop;
  await service.cycle(); await service.cycle();
  assert.deepEqual([service.snapshot().ready, service.snapshot().gatheringStopped, service.snapshot().offline], [usdt(10), false, false]);
});

test('locking while the password is still being checked keeps the account closed', slow, async () => {
  const world = createWorld(), { service } = await world.ready();
  await service.lock();
  const opening = service.unlock(PASSWORD);
  await service.lock();
  assert.equal(service.snapshot().phase, 'locked');
  await opening;
  assert.equal(service.snapshot().phase, 'locked');
  await assert.rejects(service.addClient('Ana'), fails('locked'));
  assert.equal(await service.unlock(PASSWORD), true);
});
