import { afterPictures, expect, expectFits, expectSound, slowPictures, test } from './helpers.ts';

// The first page with its water. It is only drawn where a graphics card does the work, so this needs one.
test.use({ launchOptions: { args: ['--ignore-gpu-blocklist'] } });

test.describe('with motion', () => {
  test.use({ reducedMotion: 'no-preference' });

  for (const [width, height] of [[390, 844], [820, 1180], [1440, 900], [2068, 1014]] as const) {
    test(`every scene shows its words at ${width}`, async ({ page, strict }) => {
      await page.setViewportSize({ width, height });
      await page.goto('/');
      await expect(page.locator('html')).toHaveClass(/wet flows/);
      await expect(page.getByRole('status').first()).toHaveText('Ana Duarte paid 1,200.00 USDT. Your balance is 3,960.00 USDT.');
      const end = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
      const seen = new Set<string>();
      for (let y = 0; y <= end; y += height * 0.45) {
        await page.evaluate((top) => scrollTo({ top, behavior: 'instant' }), y);
        await page.waitForTimeout(60);
        // A wave runs by itself once somebody has reached its place. It takes a second.
        await page.waitForFunction(() => [...document.querySelectorAll<HTMLElement>('.pinned :is(picture, .records > div)')].every((one) => ['', 'inset(0% 0px 0px)', 'inset(100% 0px 0px)'].includes(one.style.clipPath)));
        for (const title of await page.locator('main :is(h1, h2, h3)').evaluateAll((all) => all.filter((one) => {
          const box = one.getBoundingClientRect();
          const x = box.left + Math.min(20, box.width / 2);
          const y = box.top + Math.min(12, box.height / 2);
          return y > 0 && y < innerHeight && one.checkVisibility({ opacityProperty: true }) && (one === document.elementFromPoint(x, y) || one.contains(document.elementFromPoint(x, y)));
        }).map((one) => one.textContent))) seen.add(title);
      }
      expect(await page.locator('main :is(h1, h2, h3)').evaluateAll((all, found) => all.map((one) => one.textContent).filter((title) => !found.includes(title)), [...seen])).toEqual([]);
      await expectFits(page);
      for (const id of ['how', 'who-sees-what', 'safety', 'questions']) {
        await page.goto(`/#${id}`);
        await expect.poll(() => page.locator(`#${id}`).evaluate((one) => Math.abs(one.getBoundingClientRect().top)), `#${id}`).toBeLessThan(40);
        // A browser forgets a jump that begins in the last moments of the one before.
        await page.waitForTimeout(400);
      }
      expect(strict.strangers).toEqual([]);
    });
  }

  for (const [width, height] of [[1000, 620], [1366, 650], [1536, 730]] as const) {
    test(`a low window of ${width} by ${height} shows the scenes down to their lower end`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.goto('/');
      for (const name of ['.compare', '.how']) {
        await page.locator(name).evaluate((section: HTMLElement) => scrollTo({ top: section.getBoundingClientRect().top + scrollY + (section.offsetHeight - innerHeight) / 2, behavior: 'instant' }));
        await expect.poll(() => page.locator(`${name}.pinned > .wrap`).evaluate((one) => one.getBoundingClientRect().bottom - innerHeight)).toBeLessThan(2);
      }
    });
  }

  test('while the animation is paused, no wave stops halfway over a picture', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await expect(page.getByRole('status').first()).toContainText('3,960.00');
    await page.getByRole('button', { name: 'Pause animation' }).click();
    for (const name of ['.compare', '.how']) {
      for (const way of [0.31, 0.43, 0.67]) {
        await page.locator(name).evaluate((section: HTMLElement, part) => scrollTo({ top: section.getBoundingClientRect().top + scrollY + (section.offsetHeight - innerHeight) * part, behavior: 'instant' }), way);
        await page.waitForTimeout(150);
        for (const clip of await page.locator(`${name} :is(picture, .records > div)`).evaluateAll((all) => all.map((one) => (one as HTMLElement).style.clipPath))) expect(['', 'inset(0% 0px 0px)', 'inset(100% 0px 0px)'], `${name} at ${way}`).toContain(clip);
      }
    }
  });

  test('a pause in the middle of the first payments counts every payment once', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('status').first()).toContainText('Okafor');
    await page.getByRole('button', { name: 'Pause animation' }).click();
    const balance = page.locator('.join > p b');
    await expect(balance).toHaveText('3,960.00 USDT');
    await page.waitForTimeout(2500);
    await page.getByRole('button', { name: 'Play animation' }).click();
    await page.waitForTimeout(2000);
    await expect(balance).toHaveText('3,960.00 USDT');
  });

  test('a browser that saves power keeps sharp, moving water', async ({ page }) => {
    await slowPictures(page, 33.4);
    await page.goto('/');
    await expect(page.locator('html')).toHaveClass(/wet flows/);
    const full = await page.locator('canvas').evaluate((one: HTMLCanvasElement) => one.width);
    await afterPictures(page, 700);
    await expect(page.getByRole('button', { name: 'Pause animation' })).toBeVisible();
    expect(await page.locator('canvas').evaluate((one: HTMLCanvasElement) => one.width)).toBe(full);
  });

  test('a device that is too slow gets sharp, standing water, and "Play animation" is obeyed', async ({ page }) => {
    await slowPictures(page, 90);
    await page.goto('/');
    const full = await page.locator('canvas').evaluate((one: HTMLCanvasElement) => one.width);
    await page.getByRole('button', { name: 'Play animation' }).waitFor();
    const width = (): Promise<number> => page.locator('canvas').evaluate((one: HTMLCanvasElement) => one.width);
    await expect.poll(width).toBe(full);
    await page.getByRole('button', { name: 'Play animation' }).click();
    await afterPictures(page, 1100);
    await expect(page.getByRole('button', { name: 'Pause animation' })).toBeVisible();
    await page.getByRole('button', { name: 'Pause animation' }).click();
    await expect.poll(width).toBe(full);
  });

  test('coming back from another tab does not make the water work twice', async ({ page }) => {
    await page.addInitScript(() => {
      const ask = requestAnimationFrame.bind(window);
      let asked = 0;
      window.requestAnimationFrame = (work) => { asked++; return ask(work); };
      Object.assign(window, { askedPerFrame: async () => {
        const from = asked;
        for (let i = 0; i < 30; i++) await new Promise((done) => ask(done));
        return (asked - from) / 30;
      } });
    });
    await page.goto('/');
    await expect(page.getByRole('status').first()).toContainText('3,960.00');
    await page.evaluate(() => { for (let i = 0; i < 5; i++) document.dispatchEvent(new Event('visibilitychange')); });
    expect(await page.evaluate(() => (window as unknown as { askedPerFrame(): Promise<number> }).askedPerFrame())).toBeLessThan(1.5);
  });

  test('when the device takes the graphics card away, the page goes on without water', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('html')).toHaveClass(/wet/);
    await page.goto('/#safety');
    await page.waitForTimeout(1500);
    await page.evaluate(() => document.querySelector('canvas')!.getContext('webgl2')!.getExtension('WEBGL_lose_context')!.loseContext());
    await expect(page.locator('html')).not.toHaveClass(/wet/);
    await expect(page.locator('.join > p b')).toBeVisible();
    await expect(page.locator('canvas')).toHaveCount(0);
    await expect.poll(() => page.locator('#safety').evaluate((one) => Math.abs(one.getBoundingClientRect().top))).toBeLessThan(40);
  });

  test('people can pay, open the gate and stop the water', async ({ page }) => {
    await page.goto('/');
    const said = page.getByRole('status').first();
    await expect(said).toContainText('3,960.00');
    await page.getByRole('button', { name: 'Pay 450' }).click();
    await expect(said).toHaveText('Okafor & Sons paid 450.00 USDT. Your balance is 4,410.00 USDT.');

    await page.getByRole('button', { name: 'Try without your key' }).click();
    await expect(page.getByText('Nothing moves.')).toBeVisible();
    await expect(page.locator('.payee b')).toHaveText('0.00');
    await page.getByRole('button', { name: 'Sign with your key' }).click();
    await expect(page.getByText('200.00 USDT has left, signed with your key.')).toBeVisible();
    await expect(page.locator('.payee b')).toHaveText('200.00');

    await page.getByRole('button', { name: 'Pause animation' }).click();
    const picture = (): Promise<string> => page.locator('.pool').screenshot().then((bytes) => bytes.toString('base64'));
    await page.mouse.move(0, 0);
    await page.waitForTimeout(400);
    const still = await picture();
    await page.waitForTimeout(400);
    expect(await picture() === still).toBe(true);
    await expect(page.getByRole('button', { name: 'Play animation' })).toBeVisible();
  });

  test('the map shows each reader only what they can see', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('html')).toHaveClass(/flows/);
    const unseen = async (reader: string): Promise<string[]> => {
      await page.locator('.sees dl > div', { hasText: reader }).first().evaluate((one) => {
        const { top, height } = one.getBoundingClientRect();
        const line = innerWidth >= 992 ? innerHeight * 0.5 - height / 2 : document.querySelector('.map')!.clientHeight + 40;
        scrollTo({ top: top + scrollY - line, behavior: 'instant' });
      });
      await page.waitForTimeout(300);
      return page.locator('.map .unseen').evaluateAll((all) => all.map((one) => one.textContent.replace(/[\s…]+/g, ' ').trim()));
    };
    expect(await unseen('Your client')).toEqual(['Okafor & Sons', 'Ana Duarte', '0x5ceC 450.00', '0x218e 1,200.00', 'Your balance3,760.00', 'The wallet you pay200.00']);
    expect(await unseen('Anyone else')).toEqual(['Okafor & Sons', 'Studio Nord', 'Ana Duarte', 'Your balance3,760.00']);
    expect(await unseen('All your addresses')).toEqual(['Okafor & Sons', 'Studio Nord', 'Ana Duarte']);
  });
});

test('people who want less motion get the water standing still, and everything works', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('html')).toHaveClass(/wet still/);
  await expect(page.locator('html')).not.toHaveClass(/flows/);
  await expectSound(page);
  await page.getByRole('button', { name: 'Sign with your key' }).click();
  await expect(page.locator('.payee b')).toHaveText('200.00');
  await page.getByRole('button', { name: 'Pay 1,200' }).click();
  await expect(page.getByRole('status').first()).toHaveText('Ana Duarte paid 1,200.00 USDT. Your balance is 5,160.00 USDT.');
});
