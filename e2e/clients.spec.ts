import { createAccount, expect, expectFits, expectSound, PASSWORD, pretendNear, test } from './helpers.ts';

const isPhone = (width: number): boolean => width < 500;

test('the menu leads to all clients, and from there to each of them and back', async ({ page }) => {
  await page.goto('/demo/');
  const menu = page.getByRole('navigation', { name: 'Main' });
  await expect(menu.getByRole('link')).toHaveText(isPhone(page.viewportSize()!.width) ? ['Home', 'Clients', 'Send', 'Activity', 'Account'] : ['Home', 'Clients', 'Send', 'Wallets', 'Activity', 'Account']);
  await menu.getByRole('link', { name: 'Clients' }).click();
  await expect(page.getByRole('heading', { name: 'Clients', level: 1 })).toBeFocused();
  await expect(page.getByRole('heading', { name: '3 clients' })).toBeVisible();
  await expect(page.locator('main li[class*=entry]')).toContainText([/Ana Duarte.*1,200\.00/, /Studio Nord.*2,310\.00/, /Okafor & Sons.*450\.00/]);
  await expect(page.getByText('Only USDT on BNB Chain (BEP20)')).toBeVisible();
  await expectSound(page);
  await page.getByRole('link', { name: 'Studio Nord' }).click();
  await expect(page.getByRole('heading', { name: 'Studio Nord', level: 1 })).toBeFocused();
  await expect(menu.getByRole('link', { name: 'Clients' })).toHaveAttribute('aria-current', 'page');
  await page.locator('main').getByRole('link', { name: 'Clients' }).click();
  await page.locator('main').getByRole('link', { name: 'Add a client' }).click();
  await expect(page.getByLabel('Name of the client')).toBeVisible();
});

test('an archived client moves out of the way and comes back, and still pays into the balance', async ({ page }) => {
  await page.goto('/demo/#/clients/3');
  await page.getByRole('button', { name: 'Archive', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Their address still works' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Bring back' })).toBeFocused();
  await expectSound(page);
  await page.goto('/demo/#/');
  await expect(page.getByRole('region', { name: 'Get paid' })).toContainText('Studio Nord');
  await expect(page.getByRole('region', { name: 'Get paid' })).not.toContainText('Ana Duarte');
  await page.getByRole('button', { name: 'Get paid 250 USDT' }).click();
  await expect(page.getByText('Ana Duarte paid 250 USDT')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Balance' })).toContainText('4,009.98', { timeout: 30_000 });
  await page.goto('/demo/#/clients');
  await expect(page.getByRole('heading', { name: '2 clients' })).toBeVisible();
  const archived = page.getByRole('region', { name: 'Archived' });
  await expect(archived).toContainText(/Ana Duarte.*1,450\.00/);
  await expectSound(page);
  await archived.getByRole('link', { name: 'Ana Duarte' }).click();
  await page.getByRole('button', { name: 'Bring back' }).click();
  await expect(page.getByText('Their address still works')).toHaveCount(0);
  await page.goto('/demo/#/clients');
  await expect(page.getByRole('heading', { name: '3 clients' })).toBeVisible();
  await expect(archived).toHaveCount(0);
});

test('names stay readable at every width, and nothing is cut off', async ({ page }) => {
  await page.goto('/demo/#/clients/3');
  await page.getByRole('button', { name: 'Archive', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Bring back' })).toBeVisible();
  for (const width of [320, 390, 700, 768, 820, 959, 960, 1024, 1180, 1280, 1366, 1440, 1600, 1861, 2068, 2560]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of ['', 'clients']) {
      await page.goto(`/demo/#/${path}`);
      await expect(page.getByRole('link', { name: 'Okafor & Sons' }).first()).toBeVisible();
      const lines = await page.locator('main li strong').evaluateAll((all) => Math.max(...all.map((name) => name.getClientRects().length)));
      expect(lines, `a name on more than two lines, ${path || 'home'} at ${width}`).toBeLessThanOrEqual(2);
      await expectFits(page);
    }
  }
});

test('a button that says "Copied" stays as large as before, so that nothing moves', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  for (const [size, path] of [[320, ''], [360, ''], [390, ''], [768, 'clients'], [820, 'clients'], [1366, ''], [1366, 'clients'], [2068, ''], [2068, 'clients']] as const) {
    await page.setViewportSize({ width: size, height: 900 });
    await page.goto(`/demo/#/${path}`);
    const row = page.locator('main li[class*=entry]').filter({ hasText: 'Studio Nord' });
    const button = row.getByRole('button');
    const place = async () => { const { x, width, height } = (await button.boundingBox())!; return { x, width, height }; };
    const before = await place();
    await button.click();
    await expect(button).toContainText('Copied');
    expect(await place(), `${path || 'home'} at ${size}`).toEqual(before);
    await expectFits(page);
    await page.reload();
    await expect(button).toContainText('Copy');
  }
});

test('with many clients one is found by name or by address', async ({ page }) => {
  test.slow(); // Every new address is asked for and read back.
  await page.goto('/demo/#/clients');
  const search = page.getByLabel('Find a client');
  await expect(page.getByRole('heading', { name: '3 clients' })).toBeVisible();
  await expect(search, 'three need no search').toHaveCount(0);
  for (const name of ['Blue Door Films', 'Mira Koch', 'Harbour Cafe']) {
    await page.goto('/demo/#/clients/new');
    await page.getByLabel('Name of the client').fill(name);
    await page.getByRole('button', { name: 'Create their address' }).click();
    await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
  }
  const address = (await page.getByRole('region', { name: 'Their address for paying you' }).locator('.visually-hidden').first().textContent())!;
  await page.goto('/demo/#/clients');
  await expect(page.locator('main li[class*=entry]').first(), 'the newest first').toContainText('Harbour Cafe');
  await search.fill('MIRA');
  await expect(page.locator('main li[class*=entry]')).toHaveCount(1);
  await expect(page.locator('main li[class*=entry]')).toContainText('Mira Koch');
  await search.fill(` ${address} `);
  await expect(page.locator('main li[class*=entry]')).toHaveCount(1);
  await expect(page.locator('main li[class*=entry]')).toContainText('Harbour Cafe');
  await search.fill('nobody');
  await expect(page.getByRole('status').filter({ hasText: 'No client matches “nobody”.' })).toBeVisible();
  await expectSound(page);
  await search.fill('');
  await expect(page.locator('main li[class*=entry]')).toHaveCount(6);
  await expectFits(page);
});

test('copying hands out the address of the client in that row, and says whose it is', async ({ page, context, baseURL }) => {
  const near = await pretendNear(context, baseURL!);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await createAccount(page);
  await page.goto('/app/#/clients');
  await expect(page.getByRole('heading', { name: 'No clients yet' })).toBeVisible();
  await expectSound(page);
  const addresses: Record<string, string> = {};
  for (const name of ['Ana', 'Ben']) {
    await page.goto('/app/#/clients/new');
    await page.getByLabel('Name of the client').fill(name);
    await page.getByRole('button', { name: 'Create their address' }).click();
    await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
    addresses[name] = (await page.getByRole('region', { name: 'Their address for paying you' }).locator('.visually-hidden').first().textContent())!;
  }
  expect(addresses.Ana).not.toBe(addresses.Ben);
  for (const place of isPhone(page.viewportSize()!.width) ? [''] : ['', 'clients']) {
    await page.goto(`/app/#/${place}`);
    for (const name of ['Ana', 'Ben']) {
      await page.getByRole('button', { name: `Copy address for ${name}` }).click();
      await expect(page.getByRole('status').filter({ hasText: `Address for ${name} copied` })).toBeVisible();
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(addresses[name]);
    }
    await expect(page.getByText('Only USDT on BNB Chain (BEP20)')).toBeVisible();
  }
  if (!isPhone(page.viewportSize()!.width)) {
    // One after the other from both lists: only the last one counts, on the screen as well.
    await page.goto('/app/#/clients/1');
    await page.getByRole('button', { name: 'Archive', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Bring back' })).toBeVisible();
    await page.goto('/app/#/clients');
    await page.getByRole('button', { name: 'Copy address for Ana' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Address for Ana copied' })).toBeVisible();
    await page.getByRole('button', { name: 'Copy address for Ben' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'copied' })).toHaveText(['Address for Ben copied']);
    await expect(page.getByRole('button', { name: /^Copied/ })).toHaveCount(1);
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(addresses.Ben);
  }
  expect(near.calls).not.toContain('POST /v0/submit-intent');
});

test('after restoring from the 12 words, the page offers to look for the clients instead of calling it empty', async ({ page, context, baseURL }) => {
  await pretendNear(context, baseURL!);
  const words = await createAccount(page);
  await page.goto('/app/#/clients/new');
  await page.getByLabel('Name of the client').fill('Ana');
  await page.getByRole('button', { name: 'Create their address' }).click();
  await expect(page.getByRole('heading', { name: 'Ana', level: 1 })).toBeVisible();
  await page.goto('/app/#/account/remove');
  await page.getByLabel('Your password').fill(PASSWORD);
  await page.getByRole('button', { name: /Remove my account/ }).click();
  await page.getByRole('button', { name: 'I have 12 words' }).click();
  await page.getByLabel('Your 12 words').fill(words.join(' '));
  await page.getByLabel('New password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Restore my account' }).click();
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible({ timeout: 40_000 });
  await page.goto('/app/#/clients');
  await expect(page.getByRole('button', { name: 'Look for my clients' })).toBeVisible();
  await expect(page.getByText('No clients yet')).toHaveCount(0);
  await page.getByRole('button', { name: 'Look for my clients' }).click();
  await expect(page.getByRole('heading', { name: '1 client', exact: true })).toBeVisible({ timeout: 40_000 });
  await expect(page.locator('main li[class*=entry]')).toContainText('Client 1');
});
