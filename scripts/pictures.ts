// Takes the pictures of the first page from the demo, so that they always show the real app.
//   npm run build && npm start      then, in another window:      node scripts/pictures.ts
// It needs ffmpeg, and a graphics card for the water.
import { spawnSync } from 'node:child_process';
import { chromium, type Page } from '@playwright/test';

const BASE = process.argv[2] ?? 'http://localhost:4173';
const DRAFT = 'node_modules/.cache/picture.png';
/** A quarter of the weight of PNG, and the words stay sharp. */
const pack = (path: string, quality: number): void => {
  const { status } = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', DRAFT, '-c:v', 'libwebp', '-quality', String(quality), '-preset', 'text', path], { stdio: 'inherit' });
  if (status !== 0) throw new Error(`ffmpeg could not write ${path}`);
};
const browser = await chromium.launch({ channel: 'msedge' });
const page = await browser.newPage({ viewport: { width: 390, height: 1400 }, deviceScaleFactor: 2 });
/** Nobody holds the keys to a demo address, so the pictures must not show one that could be typed in. */
const hideAddress = (on: Page): Promise<void> => on.locator('section[aria-labelledby=address] [aria-hidden] > span').evaluateAll((all) => { for (const group of all.slice(1, -1)) group.textContent = '••••'; });
const save = async (selector: string, name: string): Promise<void> => {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.locator(selector).first().screenshot({ path: DRAFT, animations: 'disabled' });
  pack(`src/site/pictures/${name}.webp`, 88);
};

await page.goto(`${BASE}/demo/`);
await page.getByText('Up to date').waitFor();
const top = (await page.locator('main section', { hasText: 'Ready to send' }).first().boundingBox())!;
const end = (await page.locator('main section', { has: page.getByRole('heading', { name: 'Latest' }) }).last().boundingBox())!;
await page.screenshot({ path: DRAFT, clip: { ...top, height: end.y + end.height - top.y }, animations: 'disabled' });
pack('src/site/pictures/balance.webp', 88);
await page.getByRole('link', { name: 'Studio Nord', exact: true }).click();
await page.getByRole('heading', { name: 'Studio Nord' }).waitFor();
await hideAddress(page);
await save('section[aria-labelledby=address]', 'address');

await page.goto(`${BASE}/demo/#/clients/new`);
await page.getByLabel('Name of the client').fill('Studio Nord');
await save('main form', 'add');

// The same three moments on a laptop. The demo's own bar is not part of the picture.
await page.close();
const wide = await browser.newPage({ viewport: { width: 1140, height: 720 }, deviceScaleFactor: 1.5 });
const height = 735;
const saveWide = async (name: string): Promise<void> => {
  const bar = (await wide.getByRole('complementary', { name: 'Demo' }).boundingBox())!.height;
  await wide.setViewportSize({ width: 1140, height: height + Math.ceil(bar) });
  await wide.evaluate(() => { (document.activeElement as HTMLElement | null)?.blur(); scrollTo(0, 0); });
  await wide.screenshot({ path: DRAFT, clip: { x: 0, y: Math.ceil(bar), width: 1140, height }, animations: 'disabled' });
  pack(`src/site/pictures/wide-${name}.webp`, 88);
};
await wide.goto(`${BASE}/demo/`);
await wide.getByText('Up to date').waitFor();
await saveWide('balance');
await wide.getByRole('link', { name: 'Studio Nord', exact: true }).click();
await wide.getByRole('heading', { name: 'Studio Nord' }).waitFor();
await hideAddress(wide);
await saveWide('address');
await wide.goto(`${BASE}/demo/#/clients/new`);
await wide.getByLabel('Name of the client').fill('Studio Nord');
await saveWide('add');

// The icon for phones and for browsers that cannot show an SVG icon.
const icon = await browser.newPage();
for (const size of [180, 512]) {
  await icon.setViewportSize({ width: size, height: size });
  await icon.goto(`${BASE}/icon.svg`);
  await icon.screenshot({ path: `public/icon-${size}.png` });
}
await browser.close();

// The water itself, for the app: the same water as on the first page, but standing still.
const wet = await chromium.launch({ channel: 'msedge', args: ['--ignore-gpu-blocklist'] });
const sea = await wet.newPage({ viewport: { width: 1600, height: 1000 }, reducedMotion: 'reduce' });
await sea.goto(BASE);
await sea.locator('html.wet').waitFor();
await sea.evaluate(() => {
  for (const one of document.querySelectorAll<HTMLElement>('html, body, section')) one.style.background = 'none';
  for (const one of document.querySelectorAll<HTMLElement>('.top, .wrap, .footer, .calm')) one.style.visibility = 'hidden';
  scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
});
await sea.waitForTimeout(800);
// The surface always lies 80 px below the upper edge: the streams on the start screens end there.
const last = (await sea.locator('.last').boundingBox())!;
const upper = Math.round(last.y + Math.min(120, last.height * 0.16)) - 80;
await sea.screenshot({ path: DRAFT, omitBackground: true, clip: { x: 0, y: upper, width: 1600, height: 1000 - upper } });
pack('src/ui/water.webp', 78);
await wet.close();
