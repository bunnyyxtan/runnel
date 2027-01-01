import { readFileSync } from 'node:fs';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { BRAND, CONTACT, SITE } from './src/brand.ts';
import { fillPage } from './src/site/parts.ts';

const part = (name: string): string => readFileSync(new URL(`./src/site/${name}.html`, import.meta.url), 'utf8');

/** Puts the shared parts into the plain pages, and the name into all of them. */
const pages: Plugin = {
  name: 'pages',
  transformIndexHtml: {
    order: 'pre',
    handler: (html, { path }) => fillPage(html, path, { brand: BRAND, site: SITE, contact: CONTACT, top: part('header'), bottom: part('footer') }),
  },
  generateBundle() {
    this.emitFile({
      type: 'asset',
      fileName: 'site.webmanifest',
      source: JSON.stringify({ name: BRAND, short_name: BRAND, start_url: '/app/', scope: '/', display: 'standalone', background_color: '#eef5f9', theme_color: '#bcd9ea', icons: [{ src: '/icon-180.png', sizes: '180x180', type: 'image/png' }, { src: '/icon-512.png', sizes: '512x512', type: 'image/png' }] }),
    });
  },
};

/** The first page waits for its small script, so that nobody sees the dry page for a moment. Vite drops this word from the page itself. */
const wait: Plugin = {
  name: 'wait',
  transformIndexHtml: { order: 'post', handler: (html, { path }) => (path === '/index.html' ? html.replace('<script type="module"', '<script type="module" blocking="render"') : html) },
};

export default defineConfig({
  plugins: [react(), pages, wait],
  build: {
    target: 'es2023',
    // Our security headers forbid data: fonts and scripts, so nothing may be folded into another file.
    assetsInlineLimit: 0,
    modulePreload: { polyfill: false },
    rolldownOptions: { input: ['index.html', 'app/index.html', 'demo/index.html', 'terms/index.html', 'privacy/index.html', '404.html'] },
  },
  worker: { format: 'es' },
  server: { proxy: { '/api': 'http://localhost:4173' } },
});
