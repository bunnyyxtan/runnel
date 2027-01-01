// Stops "npm run deploy" while something is missing that must be right before the first visitor comes.
import { readFileSync } from 'node:fs';
import { CONTACT, SITE } from '../src/brand.ts';

interface Hosting {
  name?: string;
  workers_dev?: boolean;
  preview_urls?: boolean;
  observability?: { enabled?: boolean };
  routes?: unknown[];
}

export const readHosting = (): Hosting => JSON.parse(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, '')) as Hosting;

export function deployProblems(site: string, contact: string, hosting: Hosting): string[] {
  const host = site.replace('https://', '');
  const free = host.endsWith('.workers.dev');
  const route = { pattern: host, custom_domain: true };
  const problems: [boolean, string][] = [
    [!/^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(site), 'src/brand.ts: SITE needs the web address, such as https://runnel.example, without a slash at the end.'],
    [!/^(mailto:[^@\s"<>]+@[^@\s"<>]+|https:\/\/[^\s"<>]+)$/.test(contact), 'src/brand.ts: CONTACT needs an email address (mailto:…) or a link (https://…).'],
    [free && !new RegExp(`^${hosting.name}\\.[a-z0-9-]+\\.workers\\.dev$`).test(host), `src/brand.ts: a free address looks like https://${hosting.name}.your-account.workers.dev.`],
    // An account lives in the browser under one web address. A second address for the same site would show people an empty app.
    [site !== '' && hosting.workers_dev !== free, `wrangler.jsonc: "workers_dev" must be ${free}, so that the site has only one address.`],
    [site !== '' && JSON.stringify(hosting.routes ?? []) !== JSON.stringify(free ? [] : [route]), `wrangler.jsonc: "routes" must be ${free ? 'left out' : JSON.stringify([route])}.`],
    [hosting.preview_urls !== false, 'wrangler.jsonc: "preview_urls" must be false. A preview is a second public address that uses the partner key.'],
    [hosting.observability?.enabled !== false, 'wrangler.jsonc: "observability" must be off. The privacy page says that we keep no log.'],
  ];
  return problems.filter(([wrong]) => wrong).map(([, text]) => text);
}

if (process.argv[1]?.endsWith('before-deploy.ts')) {
  const problems = deployProblems(SITE, CONTACT, readHosting());
  if (problems.length) console.error(problems.join('\n'));
  process.exitCode = problems.length ? 1 : 0;
}
