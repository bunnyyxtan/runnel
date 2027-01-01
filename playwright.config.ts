import { defineConfig } from '@playwright/test';

export const PORT = Number(process.env.E2E_PORT ?? 4188);

// The tests run against the built pages, served by our own server with its real security headers.   npm run build && npm run e2e
export default defineConfig({
  testDir: 'e2e',
  testMatch: '*.spec.ts',
  outputDir: `node_modules/.cache/e2e-${PORT}`,
  fullyParallel: true,
  workers: 4,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  use: { baseURL: `http://localhost:${PORT}`, channel: 'msedge', reducedMotion: 'reduce' },
  projects: [
    { name: 'phone', use: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } },
    { name: 'desktop', use: { viewport: { width: 1440, height: 900 } } },
  ],
  // E2E_HOST=cloudflare runs the same tests in the runtime that the site has online.
  webServer: { command: process.env.E2E_HOST === 'cloudflare' ? `wrangler dev --port ${PORT} --ip localhost --local-upstream localhost --show-interactive-dev-session=false` : 'node server/node.ts', port: PORT, reuseExistingServer: false, env: { PORT: String(PORT), NEAR_INTENTS_KEY: '' } },
});
