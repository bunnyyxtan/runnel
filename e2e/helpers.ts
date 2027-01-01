import { type BrowserContext, expect, type Page, type Route, test as base } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { createApi } from '../server/api.ts';
import { createFakeNear, type FakeNear } from '../src/demo/fake-near.ts';

export const PASSWORD = 'blue tram at noon';
export const WALLET = '0xfB6916095ca1df60bB79Ce92cE3Ea74c37c5d359';

async function fulfill(route: Route, response: Response): Promise<void> {
  await route.fulfill({ status: response.status, headers: { ...Object.fromEntries(response.headers), 'access-control-allow-origin': '*' }, body: Buffer.from(await response.arrayBuffer()) });
}

/** The real app and our real server code, with a pretend NEAR behind them. NEAR's time is the app's time: with `clock` a test can move it on. */
export async function pretendNear(context: BrowserContext, origin: string, clock = { ahead: 0 }): Promise<FakeNear> {
  const near = createFakeNear({ now: () => Date.now() + clock.ahead, partnerKey: 'test-key', settleMs: 2000 });
  const api = createApi({ partnerKey: 'test-key', appOrigin: origin, allow: async () => true, clientKey: () => '', place: () => ({}), log: () => {}, upstream: near.fetch });
  const initOf = async (route: Route): Promise<RequestInit> => ({ method: route.request().method(), headers: await route.request().allHeaders(), body: route.request().postData() });
  await context.route((url) => url.origin !== origin, async (route) => fulfill(route, await near.fetch(route.request().url(), await initOf(route))));
  await context.route(`${origin}/api/quote`, async (route) => {
    const { headers, ...init } = await initOf(route);
    await fulfill(route, await api(new Request(route.request().url(), { ...init, headers: Object.entries(headers as Record<string, string>).filter(([name]) => !name.startsWith(':')) })));
  });
  return near;
}

/** Every test fails if a page logs an error (a broken security rule is one) or talks to a stranger. */
export const test = base.extend<{ strict: { strangers: string[] } }>({
  strict: [async ({ context, baseURL }, use) => {
    const errors: string[] = [];
    const strangers: string[] = [];
    context.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
    context.on('weberror', (error) => errors.push(error.error().message));
    context.on('request', (request) => { if (!request.url().startsWith(baseURL!) && !request.url().startsWith('data:')) strangers.push(request.url()); });
    await use({ strangers });
    expect(errors).toEqual([]);
  }, { auto: true }],
});

export async function expectSound(page: Page): Promise<void> {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.map(({ id, nodes }) => `${id}: ${nodes[0]!.target.join(' ')}`)).toEqual([]);
  await expectFits(page);
}

/** Nothing is wider than the window, and no text runs over the edge of the box it stands in. */
export async function expectFits(page: Page): Promise<void> {
  // Not innerWidth: a phone makes its window wider by itself when something sticks out.
  const problems = await page.evaluate((screenWidth) => {
    const found: string[] = [];
    if (document.documentElement.scrollWidth > screenWidth) found.push('the page is wider than the window');
    const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = texts.nextNode(); node; node = texts.nextNode()) {
      if (!node.nodeValue!.trim() || node.parentElement!.closest('.visually-hidden, script, noscript')) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const { left, right, width } = range.getBoundingClientRect();
      for (let box = node.parentElement; box && width > 0; box = box.parentElement) {
        const { backgroundColor, borderInlineEndWidth } = getComputedStyle(box);
        if (backgroundColor === 'rgba(0, 0, 0, 0)' && borderInlineEndWidth === '0px') continue;
        const edge = box.getBoundingClientRect();
        if (edge.right > screenWidth + 1 || edge.left < -1) found.push(`the box of "${node.nodeValue!.trim().slice(0, 30)}" leaves the window`);
        if (right > edge.right + 1 || left < edge.left - 1) found.push(`"${node.nodeValue!.trim().slice(0, 30)}" leaves its box`);
        break;
      }
    }
    const places = [...document.querySelectorAll('nav a')].map((link) => {
      const range = document.createRange();
      range.selectNodeContents(link);
      return range.getBoundingClientRect();
    });
    places.forEach((place, i) => {
      const next = places[i + 1];
      if (next && place.width > 0 && Math.abs(next.top - place.top) < 5 && next.left - place.right < 4) found.push('two words of the menu touch');
    });
    // An amount or a word that is broken in the middle can be misread.
    for (const element of document.querySelectorAll('[class*=money], [class*=amount], nav a, [aria-label=Demo] *')) {
      for (const child of element.childNodes) {
        for (const { 0: word, index } of child.nodeType === Node.TEXT_NODE ? child.nodeValue!.matchAll(/\S+/g) : []) {
          const range = document.createRange();
          range.setStart(child, index);
          range.setEnd(child, index + word.length);
          if (range.getClientRects().length > 1) found.push(`"${word}" is broken into pieces`);
        }
      }
    }
    return found;
  }, page.viewportSize()!.width);
  expect(problems, `${page.url()} at ${page.viewportSize()?.width}`).toEqual([]);
}

/** Makes an account the way a person does, and returns its words. */
export async function createAccount(page: Page): Promise<string[]> {
  const words = await createUpToWords(page);
  await page.getByRole('button', { name: 'I wrote them down' }).click();
  await answerWordCheck(page, words);
  await expect(page.getByText('Ready to send')).toBeVisible();
  return words;
}
export async function createUpToWords(page: Page): Promise<string[]> {
  await page.goto('/app/');
  await page.getByRole('button', { name: 'Create an account' }).click();
  await page.getByLabel('New password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByText('Only for you')).toBeVisible();
  return readWords(page);
}
export const readWords = (page: Page): Promise<string[]> => page.locator('main ol li').evaluateAll((all) => all.map((item) => item.lastChild!.textContent!));
export async function answerWordCheck(page: Page, words: readonly string[]): Promise<void> {
  for (const group of await page.getByRole('group').all()) {
    const place = Number((await group.locator('legend').textContent())!.replace(/\D/g, ''));
    await group.getByLabel(words[place - 1]!, { exact: true }).check();
  }
  await page.getByRole('button', { name: 'Check my words' }).click();
}
export async function unlock(page: Page, password = PASSWORD): Promise<void> {
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Unlock' }).click();
}
export { expect };

/** The clock of a browser that shows a picture only every `ms` milliseconds. The waiting itself is skipped. */
export async function slowPictures(page: Page, ms: number): Promise<void> {
  await page.addInitScript((each) => {
    let at = 0;
    const ask = requestAnimationFrame.bind(window);
    const tick = (): void => { at += each; Object.assign(window, { pictures: at / each }); ask(tick); };
    ask(tick);
    performance.now = () => at;
    window.requestAnimationFrame = (work) => ask(() => work(at));
  }, ms);
}
export const afterPictures = (page: Page, count: number): Promise<unknown> => page.waitForFunction((wanted) => (window as unknown as { pictures: number }).pictures >= wanted, count);
