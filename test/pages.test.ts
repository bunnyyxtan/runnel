import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { SEES } from '../src/app/text.ts';
import { deployProblems, readHosting } from '../scripts/before-deploy.ts';
import { contactPart, fillPage, SHARE_SIZE, shareTags } from '../src/site/parts.ts';

const root = new URL('../', import.meta.url);
const read = (path: string): string => readFileSync(new URL(path, root), 'utf8');
const plain = ['index.html', '404.html', 'terms/index.html', 'privacy/index.html', 'src/site/header.html', 'src/site/footer.html'];
const screens = ['src/app', 'src/demo', 'src/ui'].flatMap((folder) => readdirSync(new URL(folder, root), { recursive: true, encoding: 'utf8' }).filter((name) => /\.tsx$|text\.ts$/.test(name)).map((name) => `${folder}/${name.replaceAll('\\', '/')}`));

test('no page promises more than the product does', () => {
  const tooMuch = /untraceable|anonym|unlinkable|zero.knowledge|encrypted balance|private payout|(nobody|no one) can see|endorsed|partner|custodian|\bbank\b|guaranteed|100 ?%|military|bulletproof|unhackable/i;
  for (const path of [...plain, ...screens]) {
    const text = read(path).replace('It is not made, run or endorsed by NEAR, Tether or BNB Chain.', '');
    assert.equal(tooMuch.exec(text)?.[0], undefined, path);
  }
});

test('every link on the plain pages leads somewhere', () => {
  const ids = (path: string): string[] => [...read(path).matchAll(/\sid="([^"]+)"/g)].map((match) => match[1]!);
  for (const path of plain) {
    for (const [, href] of read(path).matchAll(/<a [^>]*href="([^"]+)"/g)) {
      const [folder, id] = href!.split('#');
      const target = folder ? `${folder.slice(1)}index.html` : path;
      assert.ok(existsSync(new URL(target, root)), `${path}: ${href}`);
      if (id && !target.startsWith('app')) assert.ok(ids(target).includes(id) || plain.some((other) => other !== target && ids(other).includes(id)), `${path}: ${href}`);
    }
  }
});

test('the pictures have the size that the page announces, so nothing jumps while it loads', () => {
  const pictures = [...read('index.html').matchAll(/(?:src|srcset)="\/([^"]+\.webp)" width="(\d+)" height="(\d+)"/g)];
  assert.equal(pictures.length, 6);
  for (const [, path, width, height] of pictures) {
    const webp = readFileSync(new URL(path!, root));
    assert.equal(webp.toString('latin1', 12, 16), 'VP8 ', path);
    assert.deepEqual([webp.readUInt16LE(26), webp.readUInt16LE(28)], [Number(width), Number(height)], path);
  }
});

test('a shared link shows the name, the sentence and the picture, once the web address is known', () => {
  const tags = shareTags(read('index.html'), '/index.html', 'https://runnel.example');
  assert.match(tags, /<link rel="canonical" href="https:\/\/runnel\.example\/" \/>/);
  assert.match(tags, /property="og:image" content="https:\/\/runnel\.example\/share\.png"/);
  assert.match(tags, /name="twitter:card" content="summary_large_image"/);
  assert.match(shareTags(read('demo/index.html'), '/demo/index.html', 'https://runnel.example'), /property="og:url" content="https:\/\/runnel\.example\/demo\/"/);
  assert.equal(shareTags(read('404.html'), '/404.html', 'https://runnel.example'), '', 'a page without a description is not made for sharing');
  assert.equal(shareTags(read('index.html'), '/index.html', ''), '', 'no address yet, so no broken picture');
  const png = readFileSync(new URL('public/share.png', root));
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [SHARE_SIZE.width, SHARE_SIZE.height]);
});

test('a filled page has the name, the contact and the share tags, and no gap is left', () => {
  const parts = { brand: 'Runnel', site: 'https://runnel.example', contact: 'mailto:hello@runnel.example', top: read('src/site/header.html'), bottom: read('src/site/footer.html') };
  for (const path of plain.filter((name) => name.endsWith('index.html') || name === '404.html')) {
    const page = fillPage(read(path), `/${path}`, parts);
    assert.doesNotMatch(page, /%BRAND%|<!-- (top|bottom|contact) -->/, path);
    assert.match(page, /<header class="top">[^]*<footer class="footer">/, path);
    assert.equal(/<a href="mailto:hello@runnel\.example">hello@runnel\.example<\/a>/.test(page), /^(terms|privacy)/.test(path), path);
    assert.equal(/og:site_name" content="Runnel"[^]*<\/head>/.test(page), path === 'index.html', path);
  }
  assert.match(contactPart('https://x.com/runnel'), /<a href="https:\/\/x\.com\/runnel">x\.com\/runnel<\/a>/);
  assert.equal(contactPart(''), '');
});

test('the site goes online only with one address, a contact, no log and no public previews', () => {
  const hosting = readHosting(), mail = 'mailto:hello@runnel.example';
  const free = { ...hosting, workers_dev: true, routes: [] };
  const own = { ...hosting, workers_dev: false, routes: [{ pattern: 'runnel.example', custom_domain: true }] };
  const count = (...ask: Parameters<typeof deployProblems>): number => deployProblems(...ask).length;
  assert.deepEqual([hosting.preview_urls, hosting.observability], [false, { enabled: false }]);
  assert.equal(count('https://runnel.me.workers.dev', mail, free), 0);
  assert.equal(count('https://runnel.example', 'https://x.com/runnel', own), 0);
  assert.equal(count('https://runnel.example', mail, { ...own, workers_dev: true }), 1, 'two addresses');
  assert.equal(count('https://runnel.example', mail, { ...own, routes: [...own.routes, { pattern: 'www.runnel.example', custom_domain: true }] }), 1, 'two addresses');
  assert.equal(count('https://runnel.example', mail, free), 2, 'still set up for the free address');
  assert.equal(count('https://runnel.workers.dev', mail, free), 1, 'the account is missing');
  for (const site of ['', 'http://runnel.example', 'https://runnel.example/', 'runnel.example']) assert.ok(count(site, mail, own) > 0, site);
  for (const contact of ['', 'hello@runnel.example', 'mailto:hello', 'mailto:a@b"onclick']) assert.equal(count('https://runnel.example', contact, own), 1, contact);
  assert.equal(count('https://runnel.example', mail, { ...own, preview_urls: true, observability: { enabled: true } }), 2);
});

test('the app says who can see what in the same words as the first page', () => {
  for (const [who, what] of SEES) assert.ok(read('index.html').includes(`<dt>${who}</dt><dd>${what}</dd>`), who);
});
