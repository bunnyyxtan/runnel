import { checksummed } from '../src/core/wallet-address.ts';
import { createAccount, expect, expectFits, expectSound, PASSWORD, pretendNear, test, WALLET } from './helpers.ts';
import type { Page } from '@playwright/test';

const UNIT = 10n ** 18n;
/** The saved wallets of the demo: one that was paid, one that was not. */
const LANDLORD = '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed', EXCHANGE = '0xdbF03B407c01E7cD3CBea99509d93f8DDDC8C6FB';
const twin = checksummed(`0x${LANDLORD.slice(2, 6)}${'1'.repeat(32)}${LANDLORD.slice(-4)}`.toLowerCase());

const rows = (page: Page) => page.locator('main li[class*=entry]');
const picker = (page: Page) => page.getByRole('group', { name: 'Wallets you pay' });
const isWide = (page: Page): boolean => page.viewportSize()!.width >= 960;

async function save(page: Page, name: string, wallet: string): Promise<void> {
  await page.getByLabel('Name', { exact: true }).fill(name);
  await page.getByLabel('Wallet address').fill(wallet);
  await page.getByRole('button', { name: 'Save wallet' }).click();
}

test('a saved wallet is picked by name, and its name stands wherever the payment shows up', async ({ page }) => {
  await page.goto('/demo/');
  // On a phone the way leads through Send, because the bar at the bottom has room for five.
  const menu = page.getByRole('navigation', { name: 'Main' });
  if (isWide(page)) await menu.getByRole('link', { name: 'Wallets' }).click();
  else {
    await menu.getByRole('link', { name: 'Send' }).click();
    await page.getByRole('link', { name: 'All wallets' }).click();
  }
  await expect(page.getByRole('heading', { name: 'Wallets', level: 1 })).toBeFocused();
  await expect(rows(page)).toContainText([/My exchange.*Not paid yet/, /Landlord.*200\.00/]);
  await expectSound(page);
  await page.getByRole('link', { name: 'My exchange', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'My exchange', level: 1 })).toBeFocused();
  await expectSound(page);
  await page.getByRole('link', { name: 'Send USDT' }).click();
  await expect(page.getByLabel('Wallet address')).toHaveValue(EXCHANGE);
  await expect(page.getByText('Saved as “My exchange”. This browser has not paid it before.')).toBeVisible();
  await expect(picker(page).getByRole('button', { name: 'My exchange' })).toHaveAttribute('aria-pressed', 'true');
  await expectSound(page);

  await page.getByLabel('They receive').fill('25');
  await page.getByRole('button', { name: 'Check payment' }).click();
  await expect(page.getByRole('heading', { name: 'Check before you send' })).toBeVisible();
  await expect(page.locator('main')).toContainText('My exchange');
  await expect(page.locator('main dl .visually-hidden').filter({ hasText: EXCHANGE }), 'the whole address, as always').toHaveCount(1);
  await expect(page.getByText('New for this browser. Compare the whole address')).toBeVisible();
  await expectSound(page);
  await page.getByRole('button', { name: 'Send 25.00 USDT' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Enter your password.' }), 'a name is no reason to skip the password').toBeVisible();
  await page.getByRole('button', { name: 'Use the demo password' }).click();
  await page.getByRole('button', { name: 'Send 25.00 USDT' }).click();
  await expect(page.getByRole('heading', { name: 'Payment arrived' })).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('main')).toContainText('My exchange');
  await expectSound(page);
  await page.goto('/demo/#/activity');
  await expect(page.getByRole('link', { name: /To My exchange/ })).toBeVisible();
  await page.goto('/demo/#/');
  await expect(page.getByRole('region', { name: 'Latest' })).toContainText('To My exchange');

  await page.goto('/demo/#/send');
  await expect(picker(page).getByRole('button'), 'in the same places as before the payment').toContainText(['My exchange', 'Landlord']);
  await picker(page).getByRole('button', { name: 'My exchange' }).click();
  await expect(page.getByText('Saved as “My exchange”. You have paid this wallet before.')).toBeVisible();
});

test('saving explains what is wrong, and a wallet can be renamed and removed', async ({ page }) => {
  await page.goto('/demo/#/wallets');
  await page.getByRole('link', { name: 'Save a wallet' }).click();
  await page.getByRole('button', { name: 'Save wallet' }).click();
  await expect(page.getByText('Enter a name.')).toBeVisible();
  await expect(page.getByText('Paste the wallet address.')).toBeVisible();
  await expect(page.getByLabel('Name', { exact: true })).toBeFocused();
  await expectSound(page);
  await save(page, 'Rent', twin);
  await expect(page.getByRole('alert').filter({ hasText: 'starts and ends like “Landlord”, but it is a different one. Scammers' })).toBeVisible();
  await save(page, 'Rent', LANDLORD.toLowerCase());
  await expect(page.getByText('You have already saved this wallet.')).toBeVisible();
  await save(page, 'landlord', WALLET);
  await expect(page.getByRole('alert').filter({ hasText: 'You already use this name.' })).toBeVisible();
  await expectFits(page);
  await save(page, 'Accountant', WALLET);
  await expect(page.getByRole('heading', { name: 'Accountant', level: 1 })).toBeFocused();
  await expect(page.locator('main .visually-hidden').filter({ hasText: WALLET })).toHaveCount(1);

  await page.getByRole('button', { name: 'Rename' }).click();
  await page.getByLabel('New name').fill('landlord');
  await page.getByRole('button', { name: 'Save name' }).click();
  await expect(page.getByText('You already use this name.')).toBeVisible();
  await page.getByLabel('New name').fill('Tax office');
  await page.getByRole('button', { name: 'Save name' }).click();
  await expect(page.getByRole('heading', { name: 'Tax office', level: 1 })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Rename' })).toBeFocused();

  await page.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(page.getByText('Remove Tax office?')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Keep it' })).toBeFocused();
  await expectSound(page);
  await page.getByRole('button', { name: 'Keep it' }).click();
  await expect(page.getByRole('button', { name: 'Remove', exact: true })).toBeFocused();
  const old = page.url();
  await page.getByRole('button', { name: 'Remove', exact: true }).click();
  await page.getByRole('button', { name: 'Remove wallet' }).click();
  await expect(page.getByRole('heading', { name: 'Wallets', level: 1 })).toBeVisible();
  await expect(rows(page)).toHaveCount(2);
  await page.goto(old);
  await expect(page.getByRole('heading', { name: 'Wallet not found' })).toBeVisible();
  await expectSound(page);
});

test('a paid wallet that is removed is gone from the lists, and its payment can bring it back', async ({ page }) => {
  await page.goto('/demo/#/wallets');
  await page.getByRole('link', { name: 'Landlord', exact: true }).click();
  await page.getByRole('button', { name: 'Remove', exact: true }).click();
  await page.getByRole('group', { name: 'Remove Landlord?' }).getByRole('button', { name: 'Remove wallet' }).click();
  await expect(page.getByRole('heading', { name: '1 wallet' })).toBeVisible();
  await expect(rows(page)).toContainText(['My exchange']);
  await page.goto('/demo/#/send');
  await expect(picker(page).getByRole('button')).toHaveText([/My exchange/]);
  await page.goto('/demo/#/activity');
  await page.getByRole('link', { name: /To 0x5aAe/ }).click();
  await page.getByRole('link', { name: 'Save this wallet' }).click();
  await expect(page.getByLabel('Wallet address')).toHaveValue(LANDLORD);
});

test('the field knows a saved wallet however it was pasted, and always says when it was not paid yet', async ({ page }) => {
  await page.goto('/demo/#/send');
  await page.getByLabel('Wallet address').fill(EXCHANGE.replace(/(.{4})/g, '$1 '));
  await expect(page.getByText('Saved as “My exchange”. This browser has not paid it before.')).toBeVisible();
  await expect(picker(page).getByRole('button', { name: 'My exchange' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByLabel('Wallet address').fill(WALLET.toLowerCase());
  await expect(page.getByText('so a typing mistake cannot be found. This browser has not paid it before.')).toBeVisible();
  await expect(picker(page).locator('[aria-pressed=true]')).toHaveCount(0);
});

test('a saved wallet that turns out to look like a paid one is marked when pressed, and refused', async ({ page }) => {
  await page.goto('/demo/#/send');
  await page.getByLabel('Wallet address').fill(WALLET);
  await page.getByLabel('They receive').fill('10');
  await page.getByRole('button', { name: 'Check payment' }).click();
  await page.getByRole('button', { name: 'Use the demo password' }).click();
  await page.getByRole('button', { name: 'Send 10.00 USDT' }).click();
  await expect(page.getByRole('heading', { name: 'Payment on its way' })).toBeVisible();
  // As long as the payment is not finished, nothing is known about the wallet, and its look-alike can be saved.
  await page.goto('/demo/#/wallets/new');
  await save(page, 'Copycat', checksummed(`0x${WALLET.slice(2, 6)}${'1'.repeat(32)}${WALLET.slice(-4)}`.toLowerCase()));
  await expect(page.getByRole('heading', { name: 'Copycat', level: 1 })).toBeVisible();
  await page.goto('/demo/#/activity');
  await page.getByRole('link', { name: /To 0xfB69/ }).click();
  await expect(page.getByRole('heading', { name: 'Payment arrived' })).toBeVisible({ timeout: 30_000 });
  await page.goto('/demo/#/send');
  await picker(page).getByRole('button', { name: 'Copycat' }).click();
  await expect(picker(page).getByRole('button', { name: 'Copycat' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByLabel('They receive').fill('10');
  await page.getByRole('button', { name: 'Check payment' }).click();
  await expect(page.getByText('Scammers create such addresses')).toBeVisible();
  await expect(page.getByLabel('Wallet address')).toBeFocused();
});

test('a link can never put an address into the form', async ({ page }) => {
  for (const id of ['unknown', WALLET, encodeURIComponent(LANDLORD), '1']) {
    await page.goto(`/demo/#/send/${id}`);
    await expect(page.getByLabel('Wallet address')).toHaveValue('');
    await page.goto(`/demo/#/wallets/${id}`);
    await expect(page.getByRole('heading', { name: 'Wallet not found' })).toBeVisible();
  }
  // Leaving the link of one wallet leaves its address behind too.
  await page.goto('/demo/#/wallets');
  await page.getByRole('link', { name: 'Landlord', exact: true }).click();
  await page.getByRole('link', { name: 'Send USDT' }).click();
  await expect(page.getByLabel('Wallet address')).toHaveValue(LANDLORD);
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Send' }).click();
  await expect(page.getByLabel('Wallet address')).toHaveValue('');
});

test('a wallet gets its name after the first payment, and only in the browser that paid it', async ({ page, context, baseURL }) => {
  test.setTimeout(120_000);
  const near = await pretendNear(context, baseURL!);
  const words = await createAccount(page);
  // From nothing: the way in is there on every screen size.
  await page.goto('/app/#/send');
  await page.getByRole('link', { name: 'Save a wallet' }).click();
  await expect(page.getByRole('heading', { name: 'Save a wallet' })).toBeVisible();
  await page.goto('/app/#/wallets');
  await expect(page.getByRole('heading', { name: 'No saved wallets yet' })).toBeVisible();
  await expectSound(page);

  await page.goto('/app/#/clients/new');
  await page.getByLabel('Name of the client').fill('Ana');
  await page.getByRole('button', { name: 'Create their address' }).click();
  near.payIn((await page.getByRole('region', { name: 'Their address for paying you' }).locator('.visually-hidden').first().textContent())!, 90n * UNIT);
  await page.goto('/app/#/');
  await expect(page.getByRole('region', { name: 'Balance' })).toContainText(/Ready to send(Hide amounts)?\s*90\.00/, { timeout: 40_000 });
  await page.goto('/app/#/send');
  await page.getByLabel('Wallet address').fill(WALLET);
  await page.getByLabel('They receive').fill('40');
  await page.getByRole('button', { name: 'Check payment' }).click();
  await page.getByLabel('Your password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Send 40.00 USDT' }).click();
  await expect(page.getByRole('heading', { name: 'Payment arrived' })).toBeVisible({ timeout: 30_000 });
  const payment = page.url().split('/').at(-1)!;

  await page.goto('/app/#/wallets');
  await expect(rows(page), 'paid, and still without a name').toContainText(['Give it a name']);
  await expectSound(page);
  await page.goto('/app/#/send');
  await picker(page).getByRole('button').click();
  await expect(page.getByLabel('Wallet address')).toHaveValue(WALLET);
  await page.goto(`/app/#/activity/${payment}`);
  await page.getByRole('link', { name: 'Save this wallet' }).click();
  await expect(page.getByLabel('Wallet address')).toHaveValue(WALLET);
  await page.getByLabel('Name', { exact: true }).fill('Landlord');
  await page.getByRole('button', { name: 'Save wallet' }).click();
  await expect(page.getByRole('heading', { name: 'Landlord', level: 1 })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Payments' })).toContainText('40.00');
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Landlord', level: 1 }), 'the way back leads to the wallet, not to an empty form').toBeVisible();
  await page.goto(`/app/#/activity/${payment}`);
  await expect(page.getByRole('link', { name: 'Open Landlord' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Save this wallet' })).toHaveCount(0);

  // On another device the payment comes from the list of NEAR only. Nobody here can vouch for its wallet.
  await page.goto('/app/#/account/remove');
  await page.getByLabel('Your password').fill(PASSWORD);
  await page.getByRole('button', { name: /Remove my account/ }).click();
  await page.getByRole('button', { name: 'I have 12 words' }).click();
  await page.getByLabel('Your 12 words').fill(words.join(' '));
  await page.getByLabel('New password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Restore my account' }).click();
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible({ timeout: 40_000 });
  await page.goto(`/app/#/activity/${payment}`);
  await expect(page.getByText('To this wallet')).toBeVisible({ timeout: 40_000 });
  await expect(page.getByRole('link', { name: /Save this wallet|Open Landlord/ })).toHaveCount(0);
  await page.goto(`/app/#/wallets/${payment}`);
  await expect(page.getByRole('heading', { name: 'Wallet not found' })).toBeVisible();
  await page.goto(`/app/#/send/${payment}`);
  await expect(page.getByLabel('Wallet address')).toHaveValue('');
});

test('the longest names and very large text fit on every screen, with the wallets of a busy account', async ({ page }) => {
  test.slow();
  await page.goto('/demo/#/wallets/new');
  await save(page, 'W'.repeat(40), WALLET);
  await expect(page.getByRole('heading', { name: 'WWWW' })).toBeVisible();
  const own = page.url().split('#/')[1]!;
  for (let i = 1; i <= 6; i += 1) {
    await page.goto('/demo/#/wallets/new');
    await save(page, `Supplier number ${i}`, checksummed(`0x${String(i).repeat(40)}`));
    await expect(page.getByRole('heading', { name: `Supplier number ${i}`, level: 1 })).toBeVisible();
  }
  await page.goto('/demo/#/send');
  await expect(picker(page).getByRole('button'), 'a shortcut, not the whole list').toHaveCount(6);
  const places = ['send', 'wallets', 'wallets/new', own, own.replace('wallets', 'send'), 'activity'];
  for (const width of [320, 390, 700, 768, 820, 960, 1024, 1366, 2068, 2560]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of places) {
      await page.goto(`/demo/#/${path}`);
      await expect(page.locator('h1')).toBeAttached();
      await expectFits(page);
    }
  }
  await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
  for (const width of [390, 768]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of places) {
      await page.goto(`/demo/#/${path}`);
      await expect(page.locator('h1')).toBeAttached();
      await expectFits(page);
    }
  }
});
