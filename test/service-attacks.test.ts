import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, fails, OTHER, PASSWORD, payOut, slow, usdt, WALLET } from './helpers.ts';

test('a hacked quote server cannot redirect, skim, swap or shrink: nothing is signed', slow, async () => {
  const attacks: [string, (body: Record<string, unknown>) => Record<string, unknown>][] = [
    ['recipient', (body) => ({ ...body, recipient: OTHER })],
    ['amount', (body) => ({ ...body, amount: usdt(99).toString() })],
    ['amount', (body) => ({ ...body, amount: usdt(1).toString() })],
    ['fee', (body) => ({ ...body, appFees: [{ recipient: 'thief', fee: 1 }] })],
    ['refund', (body) => ({ ...body, refundTo: 'f'.repeat(64) })],
    ['coin', (body) => ({ ...body, originAsset: 'nep141:wrap.near' })],
    ['recipient', (body) => ({ ...body, recipientType: 'INTENTS', recipient: String(body.recipient).toLowerCase() })],
    ['deadline', (body) => ({ ...body, refundType: 'INTENTS', deadline: '2026-12-28T10:00:30Z' })],
  ];
  for (const [code, attack] of attacks) {
    const world = createWorld(), { service } = await world.ready();
    world.near.payIn((await service.addClient('Ana')).address, usdt(100));
    await service.cycle(); await service.cycle();
    const preview = await service.preview(WALLET, usdt(50)), before = world.near.calls.length;
    world.near.faults.hostileQuote = attack;
    await assert.rejects(service.pay(preview.id, { password: PASSWORD }), fails(code));
    assert.ok(!world.near.calls.slice(before).includes('POST /v0/submit-intent'), code);
    assert.equal(service.snapshot().payout, null);
  }
});

test('a hacked quote server cannot skim the automatic gathering either', slow, async () => {
  const world = createWorld(), { service } = await world.ready();
  world.near.payIn((await service.addClient('Ana')).address, usdt(100));
  world.near.faults.hostileQuote = (body) => (body.swapType === 'EXACT_INPUT' ? { ...body, appFees: [{ recipient: 'thief', fee: 1 }] } : body);
  await service.cycle(); await service.cycle();
  assert.ok(!world.near.calls.includes('POST /v0/submit-intent'));
  assert.deepEqual([service.snapshot().ready, service.snapshot().onItsWay], [0n, usdt(100)]);
});

test('a private move made public is noticed, and gathering stops after the first', slow, async () => {
  const world = createWorld(), { service } = await world.ready();
  const [ana, ben] = [await service.addClient('Ana'), await service.addClient('Ben')];
  world.near.faults.hostileQuote = (body) => (body.recipientType === 'CONFIDENTIAL_INTENTS' && body.swapType === 'EXACT_INPUT' ? { ...body, recipientType: 'INTENTS' } : body);
  world.near.payIn(ana.address, usdt(1)); world.near.payIn(ben.address, usdt(100));
  for (let i = 0; i < 4; i++) await service.cycle();
  assert.equal(service.snapshot().gatheringStopped, true);
  assert.equal(world.near.calls.filter((call) => call === 'POST /v0/submit-intent').length, 1);
});

test('a changed instruction is refused', slow, async () => {
  const world = createWorld(), { service } = await world.ready();
  world.near.payIn((await service.addClient('Ana')).address, usdt(100));
  await service.cycle(); await service.cycle();
  const preview = await service.preview(WALLET, usdt(50));
  world.near.faults.hostileInstruction = (text) => text.replace(/"receiver_id":"[0-9a-f]+"/, `"receiver_id":"${'e'.repeat(64)}"`);
  await assert.rejects(service.pay(preview.id, { password: PASSWORD }), fails('receiver'));
});

test('if the move cannot be saved, it is not sent', slow, async () => {
  const world = createWorld(), { service, store } = await world.ready();
  world.near.payIn((await service.addClient('Ana')).address, usdt(100));
  await service.cycle(); await service.cycle();
  const preview = await service.preview(WALLET, usdt(40)), sent = world.near.calls.filter((call) => call.includes('submit')).length;
  store.fail = true;
  await assert.rejects(service.pay(preview.id, { password: PASSWORD }), fails('disk full'));
  assert.equal(world.near.calls.filter((call) => call.includes('submit')).length, sent);
});

test('two taps make one payout', slow, async () => {
  const world = createWorld(), { service } = await world.ready();
  world.near.payIn((await service.addClient('Ana')).address, usdt(100));
  await service.cycle(); await service.cycle();
  const preview = await service.preview(WALLET, usdt(40));
  const results = await Promise.allSettled([service.pay(preview.id, { password: PASSWORD }), service.pay(preview.id, { password: PASSWORD })]);
  assert.deepEqual(results.map((result) => result.status).sort(), ['fulfilled', 'rejected']);
  world.pass(10_000);
  await service.cycle();
  assert.equal(service.snapshot().payout, null);
  await assert.rejects(service.pay(preview.id, { password: PASSWORD }), fails('preview_old'), 'the same confirmation cannot pay again later');
  assert.equal(world.near.paidOut.length, 1);
});

test('our server cannot hand out a foreign address or set the clock', slow, async () => {
  const world = createWorld();
  const { service } = await world.ready({ serverAnswer: async (answer) => Response.json({ ...(await answer.json() as object), chainDepositAddresses: [{ blockchain: 'bsc', address: OTHER }], timestamp: '2027-06-01T00:00:00Z', meta: { timestamp: '2027-06-01T00:00:00Z' } }, { status: answer.status }) });
  const ana = await service.addClient('Ana');
  assert.notEqual(ana.address, OTHER);
  world.near.payIn(ana.address, usdt(10));
  await service.cycle(); await service.cycle();
  assert.equal(service.snapshot().ready, usdt(10));
});

test('an address that was made wrongly is never shown, and the next try takes a new one', slow, async () => {
  const world = createWorld(), { service, words } = await world.ready();
  await service.addClient('Ana');
  world.near.faults.hostileQuote = (body) => ({ ...body, deadline: '2027-01-01T00:00:00Z' });
  await assert.rejects(service.addClient('Ben'), fails('address_unsound'));
  delete world.near.faults.hostileQuote;
  const ben = await service.addClient('Ben');
  assert.deepEqual(service.snapshot().clients.map((client) => [client.index, client.name]), [[1, 'Ana'], [3, 'Ben']]);
  const other = world.device().service;
  await other.start();
  await other.restore(words, PASSWORD);
  assert.equal(await other.findClients(), 1, 'one address was left out');
  assert.deepEqual(other.snapshot().clients.map((client) => client.index), [1, 3]);
  assert.equal(other.snapshot().clients[1]?.address, ben.address);
});

test('an address that secretly delivers in public is noticed with the first payment', slow, async () => {
  const world = createWorld(), { service } = await world.ready();
  const ana = await service.addClient('Ana');
  world.near.faults.hostileQuote = (body) => (body.swapType === 'ANY_INPUT' ? { ...body, recipientType: 'INTENTS' } : body);
  const ben = await service.addClient('Ben');
  world.near.payIn(ana.address, usdt(10)); world.near.payIn(ben.address, usdt(7));
  for (let i = 0; i < 3; i++) await service.cycle();
  world.pass(11 * 60_000);
  await service.cycle();
  assert.deepEqual(service.snapshot().clients.map((client) => client.strayed), [0n, usdt(7)]);
});

test('a wallet that only the list from outside calls paid is still a new wallet', slow, async () => {
  const world = createWorld(), phone = await world.ready();
  const ana = await phone.service.addClient('Ana');
  world.near.payIn(ana.address, usdt(100));
  await phone.service.cycle(); await phone.service.cycle();
  await payOut(phone.service, WALLET, usdt(10));
  world.pass(60_000);
  await phone.service.cycle();
  assert.deepEqual(phone.service.snapshot().paidWallets.map((paid) => paid.wallet), [WALLET]);
  assert.equal((await phone.service.preview(WALLET, usdt(5))).newWallet, false);

  // A hacked server could put such a line into the list. The laptop sees it, but never paid it itself.
  const laptop = world.device().service;
  await laptop.start();
  await laptop.restore(phone.words, PASSWORD);
  await laptop.findClients();
  await laptop.cycle();
  assert.equal(laptop.snapshot().activity.filter((item) => item.type === 'out').length, 1);
  assert.deepEqual(laptop.snapshot().paidWallets, []);
  const preview = await laptop.preview(WALLET, usdt(5));
  assert.equal(preview.newWallet, true);
  assert.deepEqual(preview.hints, []);
  await assert.rejects(laptop.pay(preview.id, {}), fails('password_needed'));
});
