import { expect, expectFits, expectSound, test, unlock, WALLET } from './helpers.ts';

test.beforeEach(async ({ page }) => {
  await page.goto('/demo/');
  await expect(page.getByText('Up to date')).toBeVisible();
});
test.afterEach(({ strict }) => expect(strict.strangers, 'the demo talks to nobody').toEqual([]));

test('getting paid shows up on its own and becomes ready to send', async ({ page }) => {
  await expectSound(page);
  await page.getByRole('button', { name: 'Get paid 250 USDT' }).click();
  await expect(page.getByText('Ana Duarte paid 250 USDT')).toBeVisible();
  await expect(page.getByText(/Plus 250\.00.*ready in a moment/)).toBeVisible();
  await expect(page.getByText('4,009.98')).toBeVisible({ timeout: 30_000 });
});

test('sending: mistakes are explained, the review shows everything, the payment arrives', async ({ page }) => {
  await page.goto('/demo/#/send');
  await page.getByRole('button', { name: 'Check payment' }).click();
  await expect(page.getByLabel('Wallet address')).toBeFocused();
  await expectSound(page);
  await page.getByLabel('Wallet address').fill(WALLET);
  await page.getByLabel('They receive').fill('250');
  await page.getByRole('button', { name: 'Check payment' }).click();
  await expect(page.getByRole('heading', { name: 'Check before you send' })).toBeVisible();
  await expectSound(page);
  await page.getByLabel('Your password').fill('wrong password');
  await page.getByRole('button', { name: 'Send 250.00 USDT' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'does not open' })).toBeVisible();
  await page.getByLabel('Your password').fill('demo password');
  await page.getByRole('button', { name: 'Send 250.00 USDT' }).click();
  await expect(page.getByRole('button', { name: 'Go back' }), 'too late to go back').toBeDisabled();
  await expect(page.getByRole('heading', { name: 'Payment on its way' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Payment arrived' })).toBeVisible({ timeout: 30_000 });
  await expectSound(page);
});

test('"too much" goes away by itself when enough money has arrived', async ({ page }) => {
  await page.goto('/demo/#/send');
  await page.getByLabel('Wallet address').fill(WALLET);
  await page.getByLabel('They receive').fill('4000');
  await page.getByRole('button', { name: 'Check payment' }).click();
  await expect(page.getByText('You have 3,759.98')).toHaveCount(2);
  await page.getByRole('button', { name: 'Get paid 250 USDT' }).click();
  await expect(page.getByText('You have 4,009.98 USDT.')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('Enter a smaller amount')).toHaveCount(0);
});

test('the review shows exactly what is sent, down to the last digit', async ({ page }) => {
  await page.goto('/demo/#/send');
  await page.getByLabel('Wallet address').fill(WALLET);
  await page.getByLabel('They receive').fill('12.0051');
  await page.getByRole('button', { name: 'Check payment' }).click();
  await expect(page.getByRole('button', { name: 'Send 12.0051 USDT' })).toBeVisible();
  await expect(page.getByText('They receive', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Go back' }).click();
  await page.getByRole('button', { name: 'Send everything' }).click();
  await page.getByRole('button', { name: 'Check payment' }).click();
  await expect(page.getByText('They receive (about)')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Send everything, about [\d.,]+ USDT$/ })).toBeVisible();
});

test('the public view opens, closes with Escape and gives the focus back', async ({ page }) => {
  await page.getByRole('button', { name: 'Public view' }).click();
  await expect(page.getByRole('heading', { name: 'What the public sees' })).toBeVisible();
  await expectSound(page);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Public view' })).toBeFocused();
});

test('a demo address can never be paid by mistake', async ({ page, context, browserName }) => {
  test.skip(browserName !== 'chromium');
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  // Every button that copies an address: in the lists and on the page of a client.
  for (const place of ['', ...(page.viewportSize()!.width < 500 ? [] : ['clients']), 'clients/2']) {
    await page.evaluate(() => navigator.clipboard.writeText('0x'));
    await page.goto(`/demo/#/${place}`);
    await page.getByRole('button', { name: /^Copy address( for Studio Nord)?$/ }).click();
    await expect(page.getByText('Copied a note')).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText()), place).not.toContain('0x');
  }
  await expect(page.getByText('Do not send real money to it')).toBeVisible();
});

test('the longest name, the 12 words and very large text stay inside their boxes', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/demo/#/clients/new');
  await page.getByLabel('Name of the client').fill('W'.repeat(40));
  await page.getByRole('button', { name: 'Create their address' }).click();
  await expect(page.getByRole('heading', { name: 'WWWW' })).toBeVisible();
  await expectFits(page);
  await page.goto('/demo/#/');
  await expectFits(page);
  await page.goto('/demo/#/account/words');
  await page.getByLabel('Your password').fill('wrong password');
  await page.getByRole('button', { name: 'Show my words' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'does not open' })).toBeVisible();
  await page.getByLabel('Your password').fill('demo password');
  await page.getByRole('button', { name: 'Show my words' }).click();
  await expect(page.locator('main ol')).toBeFocused();
  await expectFits(page);
  await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
  // Not wider: with large text set in the browser, the switch to the wide layout moves up too, which this shortcut does not do.
  for (const width of [390, 768]) {
    await page.setViewportSize({ width, height: 900 });
    await expectFits(page);
    for (const path of ['', 'send', 'clients', 'clients/4', 'activity', 'account', 'clients/new']) {
      await page.goto(`/demo/#/${path}`);
      await expectFits(page);
    }
  }
});

test('every other screen is sound', async ({ page }) => {
  for (const [path, heading] of [['clients', 'Clients'], ['clients/new', 'Add a client'], ['clients/1', 'Okafor & Sons'], ['wallets', 'Wallets'], ['wallets/new', 'Save a wallet'], ['activity', 'Activity'], ['account', 'Account'], ['account/words', 'Your 12 words'], ['account/password', 'Change your password'], ['account/remove', 'Remove from this browser']] as const) {
    await page.goto(`/demo/#/${path}`);
    await expect(page.getByRole('heading', { name: heading, level: 1 })).toBeVisible();
    await expectSound(page);
  }
  // From the smallest phone to a big monitor.
  for (const [width, height] of [[320, 640], [390, 844], [768, 1024], [1024, 768], [1280, 800], [1920, 1080], [2560, 1440]] as const) {
    await page.setViewportSize({ width, height });
    for (const path of ['', 'send', 'clients', 'clients/1', 'activity', 'account', 'account/words']) {
      await page.goto(`/demo/#/${path}`);
      await expectFits(page);
    }
  }
  await page.getByRole('button', { name: 'Lock', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Unlock your account' })).toBeVisible();
  await expectSound(page);
  await unlock(page, 'demo password');
  await expect(page.getByText('Ready to send')).toBeVisible();
});

test('a big window shows more, not larger things', async ({ page }) => {
  const look = () => page.evaluate(() => {
    const size = (element: Element): number => parseFloat(getComputedStyle(element).fontSize);
    const boxes = [...document.querySelectorAll('main section, main form, main dl, main [class*=panel]')].map((element) => element.getBoundingClientRect()).filter((box) => box.width > 0);
    return {
      text: size(document.body),
      largest: Math.max(...[...document.querySelectorAll('main *')].map(size)),
      button: Math.max(...[...document.querySelectorAll('main button[class*=button], main a[class*=button]')].map((element) => element.getBoundingClientRect().height)),
      menu: document.querySelector('nav')!.getBoundingClientRect().left,
      used: (Math.max(...boxes.map((box) => box.right)) - Math.min(...boxes.map((box) => box.left))) / (innerWidth - document.querySelector('nav')!.getBoundingClientRect().right),
    };
  });
  for (const [width, height] of [[1280, 800], [1440, 900], [1861, 913], [2068, 1014], [2560, 1440]] as const) {
    await page.setViewportSize({ width, height });
    for (const path of ['', 'activity', 'activity/latest', 'clients', 'clients/new', 'clients/1', 'send']) {
      if (path === 'activity/latest') await page.locator('main a[href^="#/activity/"]').first().click();
      else await page.goto(`/demo/#/${path}`);
      const seen = await look();
      const where = `${path || 'home'} at ${width}`;
      expect(seen.text, where).toBeGreaterThanOrEqual(17);
      expect(seen.text, where).toBeLessThan(18.5);
      expect(seen.largest, where).toBeLessThan(60);
      expect(seen.button, where).toBeLessThanOrEqual(56);
      expect(seen.menu, where).toBeLessThan(20);
      expect(seen.used, where).toBeGreaterThan(0.65);
      await expectFits(page);
    }
    await page.goto('/demo/#/');
    expect((await page.getByRole('region', { name: 'Balance' }).boundingBox())!.height, `balance at ${width}`).toBeLessThan(222);
  }
  // The longest name and seven-digit amounts, in the smallest card and in the largest.
  await page.goto('/demo/#/clients/new');
  await page.getByLabel('Name of the client').fill('Donaudampfschifffahrtsgesellschaftsmbhco');
  await page.getByRole('button', { name: 'Create their address' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Donaudampf');
  await page.goto('/demo/#/');
  await page.evaluate(() => document.querySelectorAll('[class*=money], [class*=amount]').forEach((figure) => {
    const texts = [...figure.childNodes].filter((node) => node.nodeType === Node.TEXT_NODE);
    // The sign has a text of its own before the figure.
    if (/^\d/.test(texts.at(-1)?.nodeValue ?? '')) texts.at(-1)!.nodeValue = '1,234,567.89';
  }));
  for (const width of [1280, 1440, 2068]) {
    await page.setViewportSize({ width, height: 900 });
    await expectFits(page);
  }
});

test('hidden amounts are nowhere on the screen, except where somebody decides about a payment', async ({ page }) => {
  await page.goto('/demo/');
  await expect(page.getByText('Up to date')).toBeVisible();
  await page.getByRole('button', { name: 'Hide amounts' }).click();
  for (const place of ['', 'clients', 'activity', 'send', 'wallets']) {
    await page.goto(`/demo/#/${place}`);
    await expect(page.getByRole('heading', { level: 1 })).toBeAttached();
    await expect(page.locator('main [class*=bar] [style]'), 'no bars that show how much came from whom').toHaveCount(0);
    expect(await page.locator('main').innerText(), place).not.toMatch(/3,759|3,960|2,310|1,200|450\.00|200\.00/);
  }
  for (const which of [/Received/, /Sent/]) {
    await page.goto('/demo/#/activity');
    await page.getByRole('main').getByRole('link', { name: which }).first().click();
    await expect(page.getByRole('heading', { name: 'Who can see this payment' })).toBeVisible();
    expect(await page.locator('main').innerText(), 'the page of a payment').not.toMatch(/\d\.\d\d/);
  }
  await page.goto('/demo/#/send');
  await page.getByLabel('Wallet address').fill(WALLET);
  await expect(page.getByText('No typing mistake found.')).toBeVisible();
  await page.getByLabel('They receive').fill('99999');
  await page.getByRole('button', { name: 'Check payment' }).click();
  await expect(page.getByText('This is more than you have ready.')).toBeVisible();
  await expect(page.locator('main')).not.toContainText('3,759');
  await page.getByLabel('They receive').fill('12.34');
  await page.getByRole('button', { name: 'Check payment' }).click();
  await expect(page.locator('main').getByText('12.34 USDT').first()).toBeVisible();
  await expect(page.locator('main')).not.toContainText('•••');
  await page.getByRole('button', { name: 'Use the demo password' }).click();
  await page.getByRole('button', { name: 'Send 12.34 USDT' }).click();
  await expect(page.getByRole('heading', { name: 'Payment on its way' })).toBeVisible();
  await expect(page.locator('main'), 'seen until the payment is finished').toContainText('12.34 USDT');
  await expect(page.getByRole('heading', { name: 'Payment arrived' })).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('main'), 'and hidden afterwards').not.toContainText('12.34');
  await page.goto('/demo/#/');
  await page.getByRole('button', { name: 'Show amounts' }).click();
  await expect(page.locator('main')).toContainText('3,747.63');
});

test('nobody needs a wallet or a password of their own to try sending', async ({ page }) => {
  await page.goto('/demo/#/send');
  await page.getByRole('button', { name: 'Check payment' }).click();
  await expect(page.getByText('Paste the wallet address.')).toBeVisible();
  await page.getByRole('button', { name: 'Use a demo wallet' }).click();
  await expect(page.getByText('Paste the wallet address.')).toHaveCount(0);
  await expect(page.getByText('This browser has not paid it before.')).toBeVisible();
  await expectSound(page);
  await page.getByLabel('They receive').fill('250');
  await page.getByRole('button', { name: 'Check payment' }).click();
  await expect(page.getByRole('heading', { name: 'Check before you send' })).toBeVisible();
  const size = page.viewportSize()!;
  // Nobody has to look for the button that sends: it is there without scrolling, also in a low window.
  for (const [width, height] of [[1366, 650], [1440, 900]] as const) {
    await page.setViewportSize({ width, height });
    await expect(page.getByRole('button', { name: 'Send 250.00 USDT' })).toBeInViewport({ ratio: 1 });
  }
  await page.setViewportSize(size);
  await page.getByRole('button', { name: 'Use the demo password' }).click();
  await page.getByRole('button', { name: 'Send 250.00 USDT' }).click();
  await expect(page.getByRole('heading', { name: 'Payment arrived' })).toBeVisible({ timeout: 30_000 });
});

test('payments are listed day by day, a page at a time, and by direction', async ({ page }) => {
  test.slow(); // The demo works through ten payments one after the other, as the real app would.
  const rows = page.locator('main a[href^="#/activity/"]');
  for (let i = 0; i < 10; i += 1) await page.getByRole('button', { name: 'Get paid 250 USDT' }).click();
  await expect(page.getByRole('region', { name: 'Latest' })).toContainText('Okafor & Sons');
  await page.goto('/demo/#/activity');
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
  await expect(rows).toHaveCount(12, { timeout: 60_000 });
  await page.getByRole('button', { name: 'Show older payments' }).click();
  await expect(rows).toHaveCount(14, { timeout: 30_000 });
  await expect(page.getByRole('heading', { name: 'Yesterday' })).toBeVisible();
  await expectSound(page);
  await expectFits(page);
  await page.getByRole('button', { name: 'Sent', exact: true }).click();
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText('To Landlord');
  await page.goto('/demo/#/clients/1');
  await expect(rows.first()).toBeVisible();
  await expect(rows.first()).not.toContainText('Okafor');
  await expectSound(page);
});

test('a single payment shows its own facts, not the list of all payments again', async ({ page }) => {
  for (const [row, fact] of [[/Ana Duarte/, 'To the address you gave Ana Duarte'], [/^To Landlord/, 'To this wallet']] as const) {
    await page.goto('/demo/#/activity');
    await page.locator('main').getByRole('link', { name: row }).first().click();
    await expect(page.getByRole('heading', { name: 'Who can see this payment' })).toBeVisible();
    await expect(page.getByText(fact)).toBeVisible();
    await expect(page.locator('main li a')).toHaveCount(0);
    await expectSound(page);
    await expectFits(page);
  }
});

test('the wallet field says at once what is known about an address', async ({ page }) => {
  await page.goto('/demo/#/send');
  const field = page.getByLabel('Wallet address');
  await field.fill(WALLET.slice(0, 20));
  await expect(page.getByText('Complete,')).toHaveCount(0);
  await field.fill(WALLET.toLowerCase());
  await expect(page.getByText('a typing mistake cannot be found')).toBeVisible();
  await page.getByRole('button', { name: 'Landlord' }).click();
  await expect(page.getByText('You have paid this wallet before.')).toBeVisible();
});
