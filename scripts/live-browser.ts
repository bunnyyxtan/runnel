// The real app in a real browser against the real NEAR, with a fresh account that holds nothing. Moves no money.
//   npm start      then, in another window:      node scripts/live-browser.ts [https://the-live-site]
import { chromium, type BrowserContext, type Page } from '@playwright/test';
import { createAccount, expect, PASSWORD, unlock, WALLET } from '../e2e/helpers.ts';

const BASE = process.argv[2] ?? 'http://localhost:4173';
const browser = await chromium.launch({ channel: 'msedge' });
const contacts = new Map<string, number>();
const errors: string[] = [];
async function device(): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ baseURL: BASE, reducedMotion: 'reduce' });
  context.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  context.on('weberror', (error) => errors.push(error.error().message));
  // Aborted: the script itself reloads the page while a request is still open.
  context.on('requestfailed', (request) => request.failure()?.errorText !== 'net::ERR_ABORTED' && errors.push(`${request.method()} ${new URL(request.url()).host}: ${request.failure()?.errorText}`));
  context.on('response', (response) => {
    const url = new URL(response.url());
    if (url.origin === BASE && !url.pathname.startsWith('/api/')) return;
    const name = `${response.request().method()} ${url.host}${url.pathname.replace(/[0-9a-f]{40,}/g, '…')} ${response.status()}`;
    contacts.set(name, (contacts.get(name) ?? 0) + 1);
  });
  return { context, page: await context.newPage() };
}
let last = Date.now();
const step = (name: string): void => {
  console.log(`ok ${name} (${((Date.now() - last) / 1000).toFixed(1)} s)`);
  last = Date.now();
};
const addressOf = async (page: Page): Promise<string> => (await page.getByRole('region', { name: 'Their address for paying you' }).locator('.visually-hidden').first().textContent())!;

const { page } = await device();
try {
  const words = await createAccount(page);
  step('account created, 12 words checked');
  await expect(page.getByText('Up to date')).toBeVisible({ timeout: 20_000 });
  step('signed in at NEAR and balance read');
  await page.getByRole('link', { name: 'Add a client' }).first().click();
  await page.getByLabel('Name of the client').fill('Test client');
  await page.getByRole('button', { name: 'Create their address' }).click();
  await expect(page.getByRole('heading', { name: 'Test client' })).toBeVisible({ timeout: 20_000 });
  const address = await addressOf(page);
  expect(address).toMatch(/^0x[0-9a-fA-F]{40}$/);
  step('client added, permanent address made');
  await page.reload();
  await unlock(page);
  await expect(page.getByRole('heading', { name: 'Test client' })).toBeVisible();
  expect(await addressOf(page)).toBe(address);
  step('page reloaded, unlocked with the password, same address');
  await page.goto('/app/#/wallets/new');
  await page.getByLabel('Name', { exact: true }).fill('Test wallet');
  await page.getByLabel('Wallet address').fill(WALLET);
  await page.getByRole('button', { name: 'Save wallet' }).click();
  await expect(page.getByRole('heading', { name: 'Test wallet' })).toBeVisible();
  await page.goto('/app/#/send');
  await page.getByRole('group', { name: 'Wallets you pay' }).getByRole('button', { name: 'Test wallet' }).click();
  await expect(page.getByLabel('Wallet address')).toHaveValue(WALLET);
  step('wallet saved with a name and picked by it');
  await page.getByLabel('They receive').fill('0.10');
  await page.getByRole('button', { name: 'Check payment' }).click();
  await expect(page.getByText(/This is more than you have|You have 0.00 USDT ready/)).toBeVisible({ timeout: 20_000 });
  step('sending more than there is gets refused');

  const { page: second } = await device();
  await second.goto('/app/');
  await second.getByRole('button', { name: 'I have 12 words' }).click();
  await second.getByLabel('Your 12 words').fill(words.join(' '));
  await second.getByLabel('New password').fill(PASSWORD);
  await second.getByRole('button', { name: 'Restore my account' }).click();
  await second.getByRole('button', { name: 'Look for my clients' }).click({ timeout: 20_000 });
  await second.getByRole('region', { name: 'Get paid' }).getByRole('link').filter({ hasNotText: /Add a client|All clients/ }).first().click({ timeout: 30_000 });
  await expect(second.getByRole('region', { name: 'Their address for paying you' })).toBeVisible();
  expect(await addressOf(second)).toBe(address);
  step('second device: the 12 words find the same client address');
} catch (error) {
  process.exitCode = 1;
  console.log(`FAILED after ${((Date.now() - last) / 1000).toFixed(1)} s: ${String(error).slice(0, 700)}`);
  for (const context of browser.contexts()) for (const open of context.pages()) console.log('On the screen:', (await open.locator('main').innerText().catch(() => '')).slice(0, 500));
} finally {
  console.log([...contacts].map(([name, count]) => `${count} x ${name}`).sort().join('\n'));
  console.log(errors.length ? `Errors in the browser:\n${errors.join('\n')}` : 'No errors in the browser.');
  await browser.close();
}
