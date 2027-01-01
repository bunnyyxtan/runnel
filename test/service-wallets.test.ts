import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findPayee, listedPayees, payeesOf } from '../src/app/payees.ts';
import { walletProblem } from '../src/app/text.ts';
import { openLedger } from '../src/core/ledger.ts';
import type { Signer } from '../src/core/signer.ts';
import { checkFor } from '../src/core/wallets.ts';
import { checksummed } from '../src/core/wallet-address.ts';
import { createWorld, type Device, fails, memoryStore, OTHER, PASSWORD, payOut, slow, usdt, WALLET } from './helpers.ts';

/** Another address with the same first and last characters, as scammers make them. */
const twinOf = (wallet: string): string => checksummed(`0x${wallet.slice(2, 6)}${'1'.repeat(32)}${wallet.slice(-4)}`.toLowerCase());
const wallets = ({ service }: Device) => service.snapshot().wallets.map(({ name, wallet }) => [name, wallet]);

/** A device with 100 USDT ready to send. */
async function funded() {
  const world = createWorld(), device = await world.ready();
  const ana = await device.service.addClient('Ana');
  world.near.payIn(ana.address, usdt(100));
  await device.service.cycle(); await device.service.cycle();
  const pay = async (wallet: string): Promise<void> => {
    await payOut(device.service, wallet, usdt(10));
    world.pass(60_000);
    await device.service.cycle();
  };
  return { ...device, world, ana, pay };
}

test('a name does not make a payment easier: until this browser has paid the wallet, the password is needed', slow, async () => {
  const { service, pay } = await funded();
  await service.saveWallet({ name: 'Landlord', wallet: WALLET });
  const first = await service.preview(WALLET, usdt(10));
  assert.equal(first.newWallet, true);
  await assert.rejects(service.pay(first.id, {}), fails('password_needed'));
  await pay(WALLET);
  assert.equal((await service.preview(WALLET, usdt(10))).newWallet, false);
});

test('another address under the name of a paid wallet is a new wallet again', slow, async () => {
  const { service, pay } = await funded();
  const landlord = await service.saveWallet({ name: 'Landlord', wallet: WALLET });
  await pay(WALLET);
  await service.removeWallet(landlord.id);
  const other = await service.saveWallet({ name: 'Landlord', wallet: OTHER });
  assert.notEqual(other.id, landlord.id, 'an old link never leads to another wallet');
  const preview = await service.preview(OTHER, usdt(10));
  assert.equal(preview.newWallet, true);
  await assert.rejects(service.pay(preview.id, {}), fails('password_needed'));
});

test('an address that looks like a saved one is refused, until the saved one is removed', slow, async () => {
  const { service } = await funded();
  const landlord = await service.saveWallet({ name: 'Landlord', wallet: WALLET });
  await assert.rejects(service.saveWallet({ name: 'Rent', wallet: twinOf(WALLET) }), fails('wallet_refused'));
  await assert.rejects(service.preview(twinOf(WALLET), usdt(10)), fails('wallet_refused'));
  assert.equal((await service.preview(WALLET, usdt(10))).wallet, WALLET, 'the saved one itself can be paid');
  await service.removeWallet(landlord.id);
  await service.saveWallet({ name: 'Rent', wallet: twinOf(WALLET) });
});

test('saving a look-alike while the real wallet is being paid does not make it payable', slow, async () => {
  const { service, world } = await funded();
  await payOut(service, WALLET, usdt(10));
  await service.saveWallet({ name: 'Landlord', wallet: twinOf(WALLET) }).catch(() => undefined);
  world.pass(60_000);
  await service.cycle();
  assert.deepEqual(service.snapshot().paidWallets.map(({ wallet }) => wallet), [WALLET]);
  await assert.rejects(service.preview(twinOf(WALLET), usdt(10)), fails('wallet_refused'));
});

test('an address without capitals is kept as it came, so the missing check is still told before the first payment', slow, async () => {
  const device = await funded(), { service, pay } = device;
  await service.saveWallet({ name: 'Landlord', wallet: ` ${WALLET.toLowerCase()} ` });
  await service.saveWallet({ name: 'Exchange', wallet: OTHER });
  assert.deepEqual(wallets(device), [['Exchange', OTHER], ['Landlord', WALLET.toLowerCase()]]);
  const payee = () => payeesOf(service.snapshot()).find(({ name }) => name === 'Landlord')!.wallet;
  assert.equal((await service.preview(payee(), usdt(10))).unchecked, true);
  await pay(payee());
  assert.equal(payee(), WALLET);
  assert.equal((await service.preview(payee(), usdt(10))).unchecked, false);
});

test('what cannot be paid cannot be saved, and no wallet or name is there twice', slow, async () => {
  const device = await funded(), { service, ana } = device;
  const save = (name: string, wallet: string) => service.saveWallet({ name, wallet });
  for (const wallet of ['', '0x12', ana.address, WALLET.replace('aAeb', 'aaeb'), '0x55d398326f99059fF775485246999027B3197955']) await assert.rejects(save('Landlord', wallet), fails('wallet_refused'), wallet);
  await save('  My   landlord ', WALLET);
  await assert.rejects(save('Other', WALLET.toLowerCase()), fails('wallet_saved'));
  await assert.rejects(save('my LANDLORD', OTHER), fails('name_taken'));
  await assert.rejects(save('  ', OTHER), fails('name_empty'));
  const both = await Promise.allSettled([save('Exchange', OTHER), save('Bank', OTHER)]);
  assert.deepEqual(both.map(({ status }) => status), ['fulfilled', 'rejected']);
  await save('Ana', twinOf(OTHER).replace(/^0x..../, '0x1234').toLowerCase());
  assert.deepEqual(wallets(device).map(([name]) => name), ['Ana', 'Exchange', 'My landlord'], 'one person can be a client and a wallet');
});

test('a new name keeps the wallet, and removing takes away only the name', slow, async () => {
  const device = await funded(), { service, pay } = device;
  const landlord = await service.saveWallet({ name: 'Landlord', wallet: WALLET });
  const exchange = await service.saveWallet({ name: 'Exchange', wallet: OTHER });
  await service.renameWallet(landlord.id, 'LANDLORD');
  await assert.rejects(service.renameWallet(landlord.id, 'exchange'), fails('name_taken'));
  await assert.rejects(service.renameWallet(landlord.id, ' '), fails('name_empty'));
  assert.deepEqual(wallets(device), [['Exchange', OTHER], ['LANDLORD', WALLET]]);
  await pay(WALLET);
  await service.removeWallet(landlord.id);
  assert.deepEqual(service.snapshot().wallets, [exchange]);
  assert.equal(service.snapshot().activity.filter(({ type }) => type === 'out').length, 1);
  assert.equal((await service.preview(WALLET, usdt(10))).newWallet, false, 'the payment is still remembered');
});

test('a removed wallet leaves the lists until it is paid again, but the payment to it is not forgotten', slow, async () => {
  const { service, pay } = await funded();
  const listed = () => listedPayees(service.snapshot()).map(({ name, wallet }) => name ?? wallet);
  const landlord = await service.saveWallet({ name: 'Landlord', wallet: WALLET });
  await pay(WALLET);
  await service.removeWallet(landlord.id);
  assert.deepEqual(listed(), []);
  assert.deepEqual(payeesOf(service.snapshot()).map(({ wallet }) => wallet), [WALLET], 'its payment can still give it a name');
  await assert.rejects(service.preview(twinOf(WALLET), usdt(10)), fails('wallet_refused'));
  await service.lock(); await service.unlock(PASSWORD); await service.cycle();
  assert.deepEqual(listed(), []);
  await pay(WALLET);
  assert.deepEqual(listed(), [WALLET]);
  await service.saveWallet({ name: 'Rent', wallet: WALLET });
  assert.deepEqual(listed(), ['Rent']);
});

test('a wallet removed while a payment to it is on its way does not come back when the payment arrives', slow, async () => {
  const { service, world } = await funded();
  const landlord = await service.saveWallet({ name: 'Landlord', wallet: WALLET });
  await payOut(service, WALLET, usdt(10));
  assert.deepEqual(service.snapshot().paidWallets, []);
  await service.removeWallet(landlord.id);
  world.pass(60_000); await service.cycle();
  assert.deepEqual(service.snapshot().paidWallets.map(({ wallet }) => wallet), [WALLET]);
  assert.deepEqual(listedPayees(service.snapshot()), []);
});

test('the link to a wallet without a name stays the same after the next payment', slow, async () => {
  const { service, pay } = await funded();
  await pay(WALLET);
  const [first] = payeesOf(service.snapshot());
  await pay(WALLET);
  const [second] = payeesOf(service.snapshot());
  assert.ok(second!.paidAt! > first!.paidAt!);
  assert.equal(second!.id, first!.id);
  await service.saveWallet({ name: 'Landlord', wallet: WALLET });
  assert.equal(findPayee(payeesOf(service.snapshot()), first!.id)?.name, 'Landlord', 'and it leads to the wallet once it has a name');
});

test('names stay in this browser: they survive locking, and never leave it', slow, async () => {
  const device = await funded(), { service, world, pay, words } = device;
  const landlord = await service.saveWallet({ name: 'Landlord', wallet: WALLET });
  await pay(WALLET);
  await service.lock();
  assert.deepEqual(service.snapshot().wallets, []);
  await assert.rejects(service.saveWallet({ name: 'Exchange', wallet: OTHER }), fails('locked'));
  await service.unlock(PASSWORD);
  assert.deepEqual(service.snapshot().wallets, [landlord]);
  assert.ok(world.sent.some((request) => request.includes(WALLET)), 'the requests are really looked at');
  assert.deepEqual(world.sent.filter((request) => /landlord/i.test(request)), []);

  // The list of NEAR names the payment on a second device too. That is no reason to offer its wallet there: a hacked server could have added it.
  const laptop = world.device().service;
  await laptop.start(); await laptop.restore(words, PASSWORD); await laptop.findClients(); await laptop.cycle();
  assert.equal(laptop.snapshot().activity.filter(({ type }) => type === 'out').length, 1);
  assert.deepEqual([laptop.snapshot().wallets, payeesOf(laptop.snapshot())], [[], []]);
});

test('an account from before there were saved wallets still opens', async () => {
  const old = JSON.stringify({ version: 1, wordsChecked: true, clients: [], moves: [], asked: [] });
  const signer = { openData: async () => old, sealData: async () => ({}) } as unknown as Signer;
  const store = memoryStore();
  await store.put('data', {} as never);
  assert.deepEqual((({ wallets, removed }) => [wallets, removed])((await openLedger(signer, store, 'saved', () => {})).data), [[], []]);
});

test('payees: saved ones first, the newest on top, then paid ones without a name, each once', () => {
  const [a, b, c] = [WALLET, OTHER, '0xdbF03B407c01E7cD3CBea99509d93f8DDDC8C6FB'];
  const wallets = [{ id: 'new', name: 'Exchange', wallet: b!, since: 30 }, { id: 'old', name: 'Landlord', wallet: a!.toLowerCase(), since: 10 }];
  const paidWallets = [{ wallet: c!, at: 50, id: 'pay2', isRemoved: false }, { wallet: a!, at: 40, id: 'pay1', isRemoved: false }];
  assert.deepEqual(payeesOf({ wallets, paidWallets }), [
    { id: 'new', name: 'Exchange', wallet: b, usedAt: 30 },
    { id: 'old', name: 'Landlord', wallet: a, usedAt: 40, paidAt: 40, paymentId: 'pay1' },
    { id: 'pay2', wallet: c, usedAt: 50, paidAt: 50, paymentId: 'pay2', isRemoved: false },
  ]);
});

test('the app does not call an address a scam when it only looks like one that was saved and never paid', () => {
  const saved = [{ id: 'x', name: 'Landlord', wallet: twinOf(WALLET), since: 1 }];
  const text = (lists: Parameters<typeof checkFor>[0]): string => walletProblem(checkFor(lists, WALLET), lists as never)!;
  const unpaid = text({ clients: [], paidWallets: [], wallets: saved });
  assert.match(unpaid, /“Landlord”/); assert.match(unpaid, /One of the two may be false/); assert.doesNotMatch(unpaid, /Scammers/);
  const paid = text({ clients: [], paidWallets: [{ wallet: twinOf(WALLET) }], wallets: saved });
  assert.match(paid, /“Landlord”/); assert.match(paid, /Scammers create such addresses/);
  assert.match(text({ clients: [], paidWallets: [{ wallet: twinOf(WALLET) }], wallets: [] }), /a wallet you have paid before/);
});
