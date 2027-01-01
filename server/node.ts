// The local server: the built pages and the one API route in one process.   npm start
import { readdirSync, readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { extname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApi } from './api.ts';
import { cacheFor, headersFor } from './headers.ts';
import { createLimiter } from './limits.ts';

const PORT = Number(process.env.PORT ?? 4173);
const ORIGIN = process.env.APP_ORIGIN ?? `http://localhost:${PORT}`;
const DIST = fileURLToPath(new URL('../dist/', import.meta.url));
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json' };

// Every file is read once at the start. A request can only name one of them, so there is no path to escape from.
const files = new Map<string, Buffer>();
for (const entry of readdirSync(DIST, { recursive: true, withFileTypes: true })) {
  if (!entry.isFile()) continue;
  const path = `${entry.parentPath}/${entry.name}`;
  const name = `/${relative(DIST, path).replaceAll('\\', '/')}`.replace(/index\.html$/, '');
  files.set(name, readFileSync(path));
}

const allow = createLimiter({ limit: 30, windowMs: 60_000 });
const visitors = new WeakMap<Request, string>();
const api = createApi({
  partnerKey: process.env.NEAR_INTENTS_KEY,
  appOrigin: ORIGIN,
  allow: async (ip) => allow(ip),
  clientKey: (request) => visitors.get(request) ?? '',
  place: () => ({}), // Only the hosted version knows the visitor's country.
  log: (line) => console.log(line),
});

function toRequest(message: IncomingMessage, url: URL): Request {
  const hasBody = message.method !== 'GET' && message.method !== 'HEAD';
  const headers = new Headers(Object.entries(message.headers).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
  const request = new Request(url, { method: message.method ?? 'GET', headers, ...(hasBody ? { body: message as unknown as ReadableStream, duplex: 'half' } : {}) } as RequestInit);
  visitors.set(request, message.socket.remoteAddress ?? '');
  return request;
}

async function answer(message: IncomingMessage, response: ServerResponse): Promise<void> {
  const url = new URL(message.url ?? '/', ORIGIN);
  if (url.pathname.startsWith('/api/')) {
    const made = await api(toRequest(message, url));
    response.writeHead(made.status, Object.fromEntries(made.headers)).end(Buffer.from(await made.arrayBuffer()));
    return;
  }
  if (message.method !== 'GET' && message.method !== 'HEAD') {
    response.writeHead(405, { allow: 'GET, HEAD' }).end();
    return;
  }
  if (files.has(`${url.pathname}/`)) {
    response.writeHead(308, { location: `${url.pathname}/` }).end();
    return;
  }
  const found = files.get(url.pathname);
  const name = found ? url.pathname : '/404.html';
  const type = TYPES[extname(name) || '.html'] ?? 'application/octet-stream';
  response.writeHead(found ? 200 : 404, { ...headersFor(name), 'content-type': type, 'cache-control': cacheFor(name) });
  response.end(message.method === 'HEAD' ? undefined : (found ?? files.get('/404.html') ?? 'Not found'));
}

createServer((message, response) => {
  // An address or method that cannot be read is the visitor's mistake. It must not stop the server.
  answer(message, response).catch(() => {
    if (!response.headersSent) response.writeHead(400);
    response.end();
  });
}).listen(PORT, () => console.log(`Open ${ORIGIN}  (${process.env.NEAR_INTENTS_KEY ? 'real mode ready' : 'no NEAR_INTENTS_KEY: only the demo works'})`));
