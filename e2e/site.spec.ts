import { BRAND } from '../src/brand.ts';
import { expect, expectFits, expectSound, test } from './helpers.ts';

for (const path of ['/', '/terms/', '/privacy/']) {
  test(`${path} is sound on every width and needs no script and no stranger`, async ({ page, strict }) => {
    await page.route('**/*.js', (route) => route.fulfill({ contentType: 'text/javascript', body: '' }));
    for (const width of [320, 390, 768, 1024, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(path);
      await expectSound(page);
    }
    expect(await page.locator('script:not([type=module][src^="/assets/"])').count()).toBe(0);
    expect(strict.strangers).toEqual([]);
  });
}

test('from the first page into the demo, and from there into the real app', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Try the demo' }).first().click();
  await expect(page.getByText('Demo with pretend money')).toBeVisible();
  await page.getByRole('link', { name: 'Open real app' }).click();
  await expect(page.getByRole('button', { name: 'Create an account' })).toBeVisible();
});

test('questions open with the keyboard', async ({ page }) => {
  await page.goto('/');
  await page.getByText('Can I take a payment back?').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('A payment on the blockchain is final.')).toBeVisible();
});

test('the text can grow to twice its size without falling out of the page', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ['/', '/terms/', '/demo/']) {
    await page.goto(path);
    if (path === '/demo/') await expect(page.getByText('Up to date')).toBeVisible();
    await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
    await expectFits(page);
  }
});

test('the name and the button beside it share one line on every screen', async ({ page }) => {
  // In the app, large windows have the button at the end of the menu instead.
  for (const [path, button, widths] of [['/', 'Open app', [320, 390, 768, 960, 1440]], ['/demo/', 'Lock', [320, 390, 768, 959]]] as const) {
    for (const width of widths) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(path);
      const name = (await page.locator('header').getByRole('link', { name: BRAND, exact: true }).boundingBox())!;
      const beside = (await page.locator('header').getByText(button, { exact: true }).boundingBox())!;
      expect(Math.abs(name.y + name.height / 2 - beside.y - beside.height / 2), `${path} at ${width}`).toBeLessThan(8);
    }
  }
});
