// Makes public/share.png, the picture that X and others show for a link, from the top of the first page.
//   npm run build && npm start      then, in another window:      node scripts/share-picture.ts
import { chromium } from '@playwright/test';
import { SHARE_SIZE } from '../src/site/parts.ts';

const browser = await chromium.launch({ channel: 'msedge' });
// The page's own rules forbid added styles, also for this script.
const page = await browser.newPage({ viewport: { width: SHARE_SIZE.width / 2, height: SHARE_SIZE.height / 2 }, deviceScaleFactor: 2, bypassCSP: true, reducedMotion: 'reduce' });
await page.goto(process.argv[2] ?? 'http://localhost:4173');
// Most people see it about 500 pixels wide: few words, and none of them small.
await page.addStyleTag({ content: `
  .skip, .top nav, .top .button, .hero .actions, .hero .lead p, main > :not(.hero), .footer { display: none !important; }
  body { overflow: hidden; }
  .top { max-width: none; padding: 56px 72px 0; min-height: 0; }
  .brand { gap: 14px; font-size: 40px; }
  .brand img { width: 56px; height: 56px; }
  .landing .hero { padding: 0; }
  .hero .wrap { max-width: none; min-height: 0; height: 440px; padding: 0 72px 24px; grid-template-columns: 556px minmax(0, 1fr); gap: 48px; }
  .hero h1 { font-size: 60px; }
  .hero h1 span + span { margin-block-start: 20px; }
  .join li span { font-size: 17px; }
` });
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: 'public/share.png' });
await browser.close();
