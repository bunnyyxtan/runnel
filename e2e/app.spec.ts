import { answerWordCheck, createAccount, createUpToWords, expect, expectSound, PASSWORD, pretendNear, readWords, test, unlock, WALLET } from './helpers.ts';
import { UNIT } from '../src/core/money.ts';
import type { FakeNear } from '../src/demo/fake-near.ts';

let near: FakeNear;
let clock: { ahead: number };
test.beforeEach(async ({ context, baseURL }) => {
  clock = { ahead: 0 };
  near = await pretendNear(context, baseURL!, clock);
});

test('nobody is contacted before there is an account, and wrong words are explained', async ({ page, strict }) => {
  await page.goto('/app/');
  await expect(page.getByRole('button', { name: 'I have 12 words' })).toBeVisible();
  await expectSound(page);
  await page.getByRole('button', { name: 'I have 12 words' }).click();
  await page.getByLabel('Your 12 words').fill('one two three');
  await page.getByLabel('New password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Restore my account' }).click();
  await expect(page.getByText('You entered 3 of 12 words.')).toBeVisible();
  await expectSound(page);
  expect(strict.strangers).toEqual([]);
});

test('typed recovery words do not stay on the screen', async ({ page }) => {
  await page.clock.install();
  await page.goto('/app/');
  await page.getByRole('button', { name: 'I have 12 words' }).click();
  const words = page.getByLabel('Your 12 words');
  await words.fill('one two three');
  await page.clock.runFor('04:00');
  await expect(words).toHaveValue('one two three');
  await page.clock.runFor('01:10');
  await expect(words).toHaveValue('');
  await expect(page.getByText('Your words were removed after 5 minutes')).toBeVisible();
});

test('from nothing to a paid bill, with a reload in the middle', async ({ page }) => {
  await createAccount(page);
  await page.getByRole('link', { name: 'Add a client' }).first().click();
  await page.getByLabel('Name of the client').fill('Studio Nord');
  await page.getByRole('button', { name: 'Create their address' }).click();
  await expect(page.getByRole('heading', { name: 'Studio Nord' })).toBeVisible();
  const address = (await page.getByRole('region', { name: 'Their address for paying you' }).locator('.visually-hidden').first().textContent())!;
  expect(address).toMatch(/^0x[0-9a-fA-F]{40}$/);
  near.payIn(address, 1000n * UNIT);
  await page.goto('/app/#/');
  await expect(page.getByRole('region', { name: 'Balance' })).toContainText(/Ready to send(Hide amounts)?\s*1,000\.00/, { timeout: 40_000 });

  await page.goto('/app/#/send');
  await page.getByLabel('Wallet address').fill(WALLET);
  await page.getByLabel('They receive').fill('250');
  await page.getByRole('button', { name: 'Check payment' }).click();
  await expect(page.getByLabel('Your password')).toBeVisible();
  await expect(page.getByText(/demo/i), 'nothing of the demo in the real app').toHaveCount(0);
  await page.getByLabel('Your password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Send 250.00 USDT' }).click();
  await expect(page.getByRole('heading', { name: 'Payment on its way' })).toBeVisible();
  await page.reload();
  await unlock(page);
  await expect(page.getByRole('heading', { name: 'Payment arrived' })).toBeVisible({ timeout: 40_000 });
  expect(near.calls.filter((call) => call === 'POST /v0/submit-intent').length, 'one transfer to the balance and one payment').toBe(2);
});

test('the account moves from tab A to B and back, and a waiting tab does no harm', async ({ page, context }) => {
  await createAccount(page);
  const other = await context.newPage();
  await other.clock.install();
  await other.goto('/app/');
  await expect(other.getByRole('heading', { name: 'Open in another tab' })).toBeVisible();
  await expectSound(other);
  // Ten minutes of waiting: the background work of this tab must not touch the account of the other one.
  await other.clock.runFor(10 * 60_000);
  await expect(page.getByText('Ready to send')).toBeVisible();

  await other.getByRole('button', { name: 'Use this tab' }).click();
  await expect(page.getByRole('heading', { name: 'Open in another tab' })).toBeVisible();
  await unlock(other);
  await expect(other.getByText('Ready to send')).toBeVisible();

  await page.getByRole('button', { name: 'Use this tab' }).click();
  await expect(other.getByRole('heading', { name: 'Open in another tab' })).toBeVisible();
  await unlock(page);
  await expect(page.getByText('Ready to send')).toBeVisible();
});

test('leaving the 12 words open locks the app, and the same words can be read again', async ({ page }) => {
  await page.clock.install();
  const words = await createUpToWords(page);
  await page.clock.runFor(4 * 60_000);
  await expect(page.getByText('Only for you')).toBeVisible();
  await page.clock.runFor(90_000);
  await expect(page.getByRole('heading', { name: 'Unlock your account' })).toBeVisible();
  await unlock(page);
  await expect(page.getByText('Write down your 12 words')).toBeVisible();
  await page.getByRole('link', { name: 'Write them down' }).click();
  await page.getByLabel('Your password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Show my words' }).click();
  await expect(page.getByText('Only for you')).toBeVisible();
  expect(await readWords(page)).toEqual(words);
  await page.getByRole('button', { name: 'I wrote them down' }).click();
  await answerWordCheck(page, words);
});

test('locking while money is being gathered loses nothing', async ({ page }) => {
  await createAccount(page);
  await page.goto('/app/#/clients/new');
  await page.getByLabel('Name of the client').fill('Ana');
  await page.getByRole('button', { name: 'Create their address' }).click();
  const address = (await page.getByRole('region', { name: 'Their address for paying you' }).locator('.visually-hidden').first().textContent())!;
  near.payIn(address, 40n * UNIT);
  await page.goto('/app/#/');
  await expect(page.getByText(/Plus 40\.00/)).toBeVisible({ timeout: 40_000 });
  await page.getByRole('button', { name: 'Lock', exact: true }).click();
  await unlock(page);
  await expect(page.getByText('Up to date')).toBeVisible({ timeout: 40_000 });
  await expect(page.getByRole('region', { name: 'Balance' }).getByText('40.00')).toBeVisible();
});

test('before the first answer nothing is called zero, empty or missing', async ({ page }) => {
  await createAccount(page);
  await page.goto('/app/#/clients/new');
  await page.getByLabel('Name of the client').fill('Ana');
  await page.getByRole('button', { name: 'Create their address' }).click();
  const address = (await page.getByRole('region', { name: 'Their address for paying you' }).locator('.visually-hidden').first().textContent())!;
  near.payIn(address, 40n * UNIT - UNIT / 250n);
  await expect(page.getByText('+39.99'), 'not quite 40 is not shown as 40').toBeVisible({ timeout: 40_000 });
  await page.getByRole('link', { name: /Received.*39\.99/ }).click();
  await expect(page.getByRole('heading', { name: 'Received from Ana' })).toBeVisible();
  await expect(page.locator('main')).toContainText('+39.99');
  await expect(page.getByText('39.996 USDT')).toBeVisible();

  const { promise: answers, resolve: letAnswer } = Promise.withResolvers<void>();
  await page.route(/chaindefuser/, async (route) => { await answers; await route.fallback(); });
  await page.reload();
  await unlock(page);
  await expect(page.getByText('Checking for payments')).toBeVisible();
  await expect(page.getByText(/not found|not in the list/)).toHaveCount(0);
  await page.getByRole('link', { name: 'Home', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Home' })).toBeFocused();
  await page.getByRole('link', { name: /^Ana/ }).click();
  await expect(page.getByText('Checking for payments')).toBeVisible();
  await expect(page.getByText(/0\.00|Nothing has arrived/)).toHaveCount(0);
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Clients' }).click();
  await expect(page.getByText('Checking for payments')).toBeVisible();
  await expect(page.getByText(/0\.00|No payment yet/)).toHaveCount(0);
  await page.locator('main').getByRole('link', { name: 'Ana', exact: true }).click();
  letAnswer();
  await expect(page.getByText('+39.99')).toBeVisible({ timeout: 40_000 });
});

test('nothing readable is left in the browser, and removing the account leaves nothing at all', async ({ page }) => {
  const words = await createAccount(page);
  const stored = (): Promise<string> => page.evaluate(async () => {
    const all: string[] = [JSON.stringify({ ...localStorage }), JSON.stringify({ ...sessionStorage }), document.cookie];
    for (const { name } of await indexedDB.databases()) {
      const db = await new Promise<IDBDatabase>((done) => { const open = indexedDB.open(name!); open.onsuccess = () => done(open.result); });
      for (const store of db.objectStoreNames) {
        const records = await new Promise<unknown[]>((done) => { const get = db.transaction(store).objectStore(store).getAll(); get.onsuccess = () => done(get.result); });
        all.push(...records.map((record) => JSON.stringify(record, (_, value: unknown) => (value instanceof Uint8Array ? String.fromCharCode(...value) : value))));
      }
      db.close();
    }
    return all.join('\n');
  });
  const before = await stored();
  expect(before.length).toBeGreaterThan(100);
  for (const secret of [words.join(' '), PASSWORD, ...words.filter((word) => word.length > 5)]) expect(before).not.toContain(secret);
  await page.goto('/app/#/account/remove');
  await page.getByLabel('Your password').fill(PASSWORD);
  await page.getByRole('button', { name: /Remove my account/ }).click();
  await expect(page.getByRole('button', { name: 'Create an account' })).toBeVisible();
  expect((await stored()).length).toBeLessThan(20);
});

test('a payment that got lost on the way is sent again with one tap, and arrives once', async ({ page }) => {
  test.setTimeout(120_000);
  await createAccount(page);
  await page.goto('/app/#/clients/new');
  await page.getByLabel('Name of the client').fill('Ana');
  await page.getByRole('button', { name: 'Create their address' }).click();
  near.payIn((await page.getByRole('region', { name: 'Their address for paying you' }).locator('.visually-hidden').first().textContent())!, 90n * UNIT);
  await page.goto('/app/#/');
  await expect(page.getByRole('region', { name: 'Balance' })).toContainText(/Ready to send(Hide amounts)?\s*90\.00/, { timeout: 40_000 });

  // The payment never reaches NEAR. The app ignores the answer, so it does not matter what it says.
  const submit = '**/v0/submit-intent';
  await page.route(submit, (route) => route.fulfill({ status: 201, headers: { 'access-control-allow-origin': '*' }, json: {} }));
  await page.goto('/app/#/send');
  await page.getByLabel('Wallet address').fill(WALLET);
  await page.getByLabel('They receive').fill('40');
  await page.getByRole('button', { name: 'Check payment' }).click();
  await page.getByLabel('Your password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Send 40.00 USDT' }).click();
  await expect(page.getByRole('heading', { name: 'Payment on its way' })).toBeVisible();
  await expect(page.getByText('Keep this page open')).toBeVisible();
  await page.unroute(submit);

  clock.ahead = 40_000;
  const unclear = page.getByRole('heading', { name: 'Payment not confirmed yet' }), again = page.getByRole('button', { name: 'Try again' });
  await expect(again).toBeVisible();
  await expect(unclear).toBeFocused();
  await expectSound(page);
  const list = '**/v0/quotes?*';
  await page.route(list, (route) => route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, json: {} }));
  await expect(page.getByText('The app cannot see whether NEAR Intents has this payment.')).toBeVisible();
  await expect(again).toBeHidden();
  await expectSound(page);
  await page.unroute(list);
  clock.ahead = 11 * 60_000;
  await expect(page.getByText('The time for trying again is over')).toBeVisible();
  await expect(unclear).toBeVisible();
  await expectSound(page);
  clock.ahead = 40_000;
  await expect(again).toBeVisible();
  await page.goto('/app/#/');
  await expect(page.getByText('Payment of 40.00 USDT not confirmed yet')).toBeVisible();
  await expect(page.getByText('may have been lost on the way')).toBeVisible();
  await expectSound(page);
  await page.goto('/app/#/send');
  await expect(page.getByText('Your last payment is not confirmed yet')).toBeVisible();
  await expectSound(page);
  await page.getByRole('link', { name: 'Open it' }).click();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { name: 'Payment on its way' })).toBeFocused();
  await expect(page.getByRole('heading', { name: 'Payment arrived' })).toBeVisible();
  expect(near.paidOut).toEqual([{ wallet: WALLET, amount: 40n * UNIT }]);
});

test('the app warns before it locks itself, stays open when somebody is there, and says why it locked', async ({ page }) => {
  await page.clock.install();
  await createAccount(page);
  const warning = page.getByText('The app locks itself in a few seconds');
  await page.clock.runFor(4 * 60_000);
  await expect(warning).toHaveCount(0);
  await page.clock.runFor(40_000);
  await expect(warning).toBeVisible();
  // The finger is down: the warning has to stay until the tap is over, or the tap would press what lies under it.
  await page.getByRole('button', { name: 'Stay open' }).dispatchEvent('pointerdown');
  await expect(warning).toBeVisible();
  // Screen readers and voice control only send a click.
  await page.getByRole('button', { name: 'Stay open' }).dispatchEvent('click');
  await expect(warning).toHaveCount(0);
  await page.clock.runFor(4 * 60_000);
  await expect(page.getByText('Ready to send')).toBeVisible();
  await page.clock.runFor(70_000);
  await expect(page.getByText('The app locked itself because nobody used it for 5 minutes.')).toBeVisible();
  await unlock(page);
  await expect(page.getByText('Ready to send')).toBeVisible();
  await page.getByRole('button', { name: 'Lock', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Unlock' })).toBeVisible();
  await expect(page.getByText('The app locked itself')).toHaveCount(0);
  await unlock(page);
  await expect(page.getByText('Ready to send')).toBeVisible();
  await page.clock.setSystemTime(Date.now() - 24 * 3_600_000);
  await page.clock.runFor(6000);
  await expect(page.getByRole('button', { name: 'Unlock' })).toBeVisible();
});
