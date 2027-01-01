import { expect, expectFits, test } from './helpers.ts';

// A browser on Windows that may not use the graphics card: the processor draws.
test.use({ launchOptions: { args: ['--use-gl=angle', '--use-angle=d3d11-warp-webgl', '--disable-gpu-compositing'] }, reducedMotion: 'no-preference' });

/** While the page loads, every look at the clock is `ms` later than the one before. So the test decides how quick the processor seems. */
const clock = (ms: number): void => {
  const real = performance.now.bind(performance);
  let looks = 0;
  let isLoaded = false;
  addEventListener('load', () => { isLoaded = true; });
  performance.now = () => (isLoaded ? real() : ms * looks++);
};

test('without a graphics card, a quick processor shows lighter water that moves', async ({ page }) => {
  await page.addInitScript(clock, 1);
  await page.goto('/');
  await expect(page.locator('html')).toHaveClass(/wet flows/);
  await expect(page.getByRole('status').first()).toContainText('3,960.00');
  await expect(page.getByRole('button', { name: 'Pause animation' })).toBeVisible();
  expect(await page.locator('canvas').evaluate((one: HTMLCanvasElement) => one.width * one.height)).toBeLessThan(820_000);
  await expectFits(page);
});

test('without a graphics card, a slow processor keeps the plain page', async ({ page }) => {
  await page.addInitScript(clock, 100);
  await page.goto('/');
  await expect(page.locator('.join > p b')).toBeVisible();
  await expect(page.locator('html')).not.toHaveClass(/wet/);
  await expect(page.locator('canvas')).toHaveCount(0);
  await expectFits(page);
});

test.describe('less motion', () => {
  test.use({ reducedMotion: 'reduce' });
  test('without a graphics card, people who want less motion get the plain page', async ({ page }) => {
    await page.addInitScript(clock, 1);
    await page.goto('/');
    await expect(page.locator('.join > p b')).toBeVisible();
    await expect(page.locator('html')).not.toHaveClass(/wet/);
  });
});
