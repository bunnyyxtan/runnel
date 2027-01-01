import { connect } from 'node:net';
import { readdirSync, readFileSync } from 'node:fs';
import { PORT } from '../playwright.config.ts';
import { expect, test } from './helpers.ts';

test.skip(({ isMobile }) => isMobile, 'the same server for both');

const raw = (text: string): Promise<string> =>
  new Promise((done, fail) => {
    let answer = '';
    const socket = connect(PORT, 'localhost', () => socket.write(text));
    socket.on('data', (part) => (answer += part)).on('end', () => done(answer.split('\r\n\r\n')[0]!)).on('error', fail);
    socket.setTimeout(3000, () => { socket.destroy(); done(answer.split('\r\n\r\n')[0]!); });
  });

test('broken requests are refused and the server keeps running', async ({ request }) => {
  // Refused, or sent to another address on this site. Cloudflare tidies up double slashes that way.
  for (const line of ['GET //[ HTTP/1.1', 'TRACE / HTTP/1.1', 'GET /..%2f..%2fpackage.json HTTP/1.1', 'GET /../server/node.ts HTTP/1.1', 'GET //evil.test/app HTTP/1.1', 'POST /api/quote HTTP/1.1']) {
    expect(await raw(`${line}\r\nHost: localhost\r\nConnection: close\r\n\r\n`), line).toMatch(/^HTTP\/1\.1 (40[0345] |30[78] [^]*\r\nlocation: \/(?![/\\]))/i);
  }
  expect((await request.get('/')).status()).toBe(200);
});

test('every page is sent with its rules, and only the real app may talk to NEAR', async ({ request }) => {
  for (const path of ['/', '/demo/', '/app/', '/terms/', '/privacy/', '/nothing-here']) {
    const rules = (await request.get(path)).headers()['content-security-policy']!;
    expect(rules).toContain("default-src 'none'");
    expect(rules).toContain("script-src 'self'");
    expect(rules).not.toContain('unsafe');
    expect(rules.includes('chaindefuser'), path).toBe(path === '/app/');
  }
});

test('the pages that people download contain no key and no demo code in the real app', () => {
  const read = (name: string): string => readFileSync(`dist/${name}`, 'utf8');
  const scripts = readdirSync('dist/assets').filter((name) => name.endsWith('.js'));
  for (const name of scripts) expect(read(`assets/${name}`), name).not.toMatch(/NEAR_INTENTS_KEY|eyJhbGciOi/);
  const partsOf = (page: string): string[] => {
    const entry = /src="\/assets\/([^"]+\.js)"/.exec(read(page))![1]!;
    return [entry, ...[...read(`assets/${entry}`).matchAll(/["']\.\/([\w-]+\.js)["']/g)].map((match) => match[1]!)];
  };
  // A sentence that only the pretend network says.
  const pretend = (page: string): boolean => partsOf(page).some((name) => read(`assets/${name}`).includes('Quote already exists'));
  expect(pretend('demo/index.html')).toBe(true);
  expect(pretend('app/index.html')).toBe(false);
});
