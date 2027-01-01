import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, fails, memoryStore, OTHER, PASSWORD, payOut, slow, usdt, WALLET } from './helpers.ts';

test('the whole way: two clients pay, the money gathers, one exact payout', slow, async () => {
  const world = createWorld(), { service } = await world.ready();
  const ana = await service.addClient('Ana'), ben = await service.addClient(' Ben  Studio ');
  assert.notEqual(ana.address, ben.address);
  assert.equal(ben.name, 'Ben Studio');
  world.near.payIn(ana.address, usdt(300));
  world.pass(1000);
  world.near.payIn(ben.address, usdt(200));
  await service.cycle();
  await service.cycle();
  const { ready, onItsWay, checking, activity } = service.snapshot();
  assert.deepEqual([ready, onItsWay, checking], [usdt(500), 0n, false]);
  assert.deepEqual(activity.map((item) => [item.type, item.type === 'in' ? item.clientName : '', item.amount]), [['in', 'Ben Studio', usdt(200)], ['in', 'Ana', usdt(300)]]);

  const preview = await service.preview(WALLET, usdt(250));
  assert.equal(preview.receives, usdt(250));
  assert.ok(preview.total > usdt(250.01) && preview.total < usdt(250.02));
  assert.equal(preview.newWallet, true);
  await service.pay(preview.id, { password: PASSWORD });
  world.pass(10_000);
  await service.cycle();
  assert.deepEqual(world.near.paidOut, [{ wallet: WALLET, amount: usdt(250) }]);
  assert.equal(service.snapshot().payout, null);
  const last = service.snapshot().activity[0]!;
  assert.deepEqual([last.type, last.amount, last.state], ['out', usdt(250), 'done']);
  assert.match(last.txHash!, /^0x/);
  await payOut(service, WALLET, 'all');
  world.pass(10_000);
  await service.cycle();
  assert.equal(service.snapshot().ready, 0n);
});

test('limits before anything is sent', slow, async () => {
  const world = createWorld(), device = world.device();
  await device.service.start();
  await device.service.create(PASSWORD);
  await assert.rejects(device.service.addClient('Ana'), fails('words_not_checked'));
  await device.service.wordsWereChecked();
  const ana = await device.service.addClient('Ana');
  await assert.rejects(device.service.addClient('ana'), fails('name_taken'));
  await assert.rejects(device.service.addClient('   '), fails('name_empty'));
  world.near.payIn(ana.address, usdt(5));
  await device.service.cycle(); await device.service.cycle();
  await assert.rejects(device.service.preview(WALLET, usdt(5)), fails('not_enough'));
  await assert.rejects(device.service.preview(ana.address, usdt(1)), fails('wallet_refused'));
  const preview = await device.service.preview(WALLET, usdt(1));
  await assert.rejects(device.service.pay(preview.id, {}), fails('password_needed'));
  await assert.rejects(device.service.pay(preview.id, { password: 'something else' }), fails('password_wrong'));
  assert.equal(world.near.paidOut.length, 0);
});

test('the answer to a payout gets lost: it is followed, not repeated', slow, async () => {
  const world = createWorld(), { service } = await world.ready();
  world.near.payIn((await service.addClient('Ana')).address, usdt(100));
  await service.cycle(); await service.cycle();
  world.near.faults.loseAnswer = (path) => path === '/v0/submit-intent';
  const move = await payOut(service, WALLET, usdt(40));
  assert.equal(move.state, 'sent');
  await assert.rejects(payOut(service, WALLET, usdt(40)), fails('payout_open'));
  world.pass(10_000);
  await service.cycle();
  assert.equal(service.snapshot().activity[0]!.state, 'done');
  assert.equal(world.near.paidOut.length, 1);
});

test('a payout that never left stays blocked until it can no longer be used, whatever the device clock says', slow, async () => {
  const world = createWorld(), store = memoryStore();
  const { service } = await world.ready({ store });
  world.near.payIn((await service.addClient('Ana')).address, usdt(100));
  await service.cycle(); await service.cycle();
  world.near.faults.drop = (path) => path === '/v0/submit-intent';
  await payOut(service, WALLET, usdt(40));
  delete world.near.faults.drop;
  const fast = world.device({ store, clockError: 5 * 24 * 3600_000 }).service;
  await fast.start();
  assert.ok(await fast.unlock(PASSWORD));
  await fast.cycle();
  assert.equal(fast.snapshot().payout?.state, 'sent', 'a fast clock must not free it');
  await assert.rejects(payOut(fast, WALLET, usdt(40)), fails('payout_open'));
  for (const wait of [2 * 24 * 3600_000, 24 * 3600_000 + 5 * 60_000]) {
    world.pass(wait);
    await fast.cycle();
    assert.equal(fast.snapshot().payout?.state, 'sent', 'the signed instruction could still be used');
  }
  world.pass(6 * 60_000);
  world.near.faults.drop = (path) => path === '/v0/quotes';
  await fast.cycle();
  assert.equal(fast.snapshot().payout?.state, 'sent', 'no answer from NEAR must not free it');
  delete world.near.faults.drop;
  await fast.cycle();
  assert.equal(fast.snapshot().payout, null);
  assert.equal(fast.snapshot().activity.find((item) => item.type === 'out')?.state, 'expired');
  assert.equal(world.near.paidOut.length, 0);
});

test('unknown words from NEAR never count as failed', slow, async () => {
  const world = createWorld(), { service } = await world.ready();
  world.near.payIn((await service.addClient('Ana')).address, usdt(100));
  await service.cycle(); await service.cycle();
  world.near.faults.status = 'SOMETHING_NEW';
  await payOut(service, WALLET, usdt(40));
  world.pass(5 * 24 * 3600_000);
  await service.cycle();
  assert.equal(service.snapshot().payout?.state, 'sent');
  await assert.rejects(payOut(service, OTHER, usdt(1)), fails('payout_open'));
});

test('refunded and failed payouts are told apart and free the way', slow, async () => {
  for (const [status, state] of [['REFUNDED', 'returned'], ['FAILED', 'failed']] as const) {
    const world = createWorld(), { service } = await world.ready();
    world.near.payIn((await service.addClient('Ana')).address, usdt(100));
    await service.cycle(); await service.cycle();
    world.near.faults.status = status;
    await payOut(service, WALLET, usdt(40));
    world.pass(10_000);
    await service.cycle();
    assert.equal(service.snapshot().payout, null);
    assert.equal(service.snapshot().activity[0]!.state, state);
  }
});

test('other coins are shown, not counted as USDT and not touched', slow, async () => {
  const world = createWorld(), { service } = await world.ready();
  const ana = await service.addClient('Ana');
  world.near.payIn(ana.address, 7n, 'nep141:base-usdc.example');
  await service.cycle(); await service.cycle();
  assert.deepEqual([service.snapshot().ready, service.snapshot().onItsWay], [0n, 0n]);
  assert.deepEqual(service.snapshot().clients[0]!.otherCoins, [{ asset: 'nep141:base-usdc.example', amount: 7n }]);
  assert.ok(!world.near.calls.includes('POST /v0/submit-intent'));
});

test('when NEAR is unreachable the last figures stay and are marked', slow, async () => {
  const world = createWorld(), { service } = await world.ready();
  world.near.payIn((await service.addClient('Ana')).address, usdt(100));
  await service.cycle(); await service.cycle();
  world.near.faults.drop = () => true;
  await service.cycle();
  assert.deepEqual([service.snapshot().ready, service.snapshot().checking, service.snapshot().offline], [usdt(100), true, true]);
});

test('what an observer could guess is said before paying', slow, async () => {
  const world = createWorld(), { service } = await world.ready();
  world.near.payIn((await service.addClient('Ana')).address, usdt(100));
  world.near.payIn(service.snapshot().clients[0]!.address, usdt(60));
  await service.cycle(); await service.cycle();
  assert.deepEqual((await service.preview(WALLET, usdt(100))).hints, [{ kind: 'same_amount', clientName: 'Ana', amount: usdt(100) }]);
  assert.deepEqual((await service.preview(WALLET, usdt(75))).hints, []);
  await payOut(service, WALLET, usdt(75));
  world.pass(10_000);
  await service.cycle();
  assert.deepEqual((await service.preview(WALLET, usdt(11))).hints, [{ kind: 'paid_before' }]);
});
