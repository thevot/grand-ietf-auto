import { defineConfig } from '@playwright/test';

/**
 * Browser tests (`npm run test:e2e`) run the game in an installed Google Chrome against the Vite
 * dev server, so no browser download is needed. `E2E_CHANNEL=msedge` uses Edge instead.
 */
const PORT = Number(process.env.E2E_PORT ?? 5187);

export default defineConfig({
  testDir: './e2e',
  // One worker: every test boots a full game loop, and timing-based checks should not compete.
  workers: 1,
  fullyParallel: false,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    channel: process.env.E2E_CHANNEL ?? 'chrome',
    viewport: { width: 1366, height: 768 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: `npm run dev -- --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
