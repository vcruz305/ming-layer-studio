// Playwright config for Ming Layer Studio e2e tests (owner A6).
// Uses the system Google Chrome (no browser download). Never run `npx playwright install`.
//
// Modes:
//   npm run test:e2e                         -> builds dist (base /ming-layer-studio/), serves it with
//                                               `vite preview` on 127.0.0.1:4173, runs all specs.
//   PLAYWRIGHT_BASE_URL=https://host/path/ npm run test:e2e
//                                            -> no local server; runs the same specs against a deployed URL.
//   CHROME_PATH=/path/to/chrome              -> override the browser binary (default /usr/bin/google-chrome).
import { defineConfig } from '@playwright/test';
import { existsSync } from 'node:fs';

const PORT = 4173;
const LOCAL_BASE = `http://127.0.0.1:${PORT}/ming-layer-studio/`;
const external = process.env.PLAYWRIGHT_BASE_URL;
const baseURL = external && external.length > 0 ? external : LOCAL_BASE;

const chromePath = process.env.CHROME_PATH ?? '/usr/bin/google-chrome';
const haveChrome = existsSync(chromePath);

// Pixel-7-like emulation for the mobile project (hand-rolled so no bundled-browser defaults leak in).
const mobileEmulation = {
  viewport: { width: 412, height: 915 },
  deviceScaleFactor: 2.625,
  isMobile: true,
  hasTouch: true,
  userAgent:
    'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/155.0.0.0 Mobile Safari/537.36',
};

export default defineConfig({
  testDir: 'tests/e2e',
  outputDir: 'test-results',
  // Specs share fixed ports (fake bridge on 8799); run serially to avoid collisions.
  workers: 1,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 10_000 },
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],

  // Local mode only: build with the GitHub-Pages base and serve the build. Skipped when PLAYWRIGHT_BASE_URL is set.
  webServer: external
    ? undefined
    : {
        command: `npx vite build --base /ming-layer-studio/ && npx vite preview --host 127.0.0.1 --port ${PORT} --strictPort --base /ming-layer-studio/`,
        url: LOCAL_BASE,
        reuseExistingServer: false,
        timeout: 180_000,
        stdout: 'pipe',
        stderr: 'pipe',
      },

  use: {
    baseURL,
    headless: true,
    // Prefer system Chrome. If it is missing, fall back to Playwright's channel lookup (will fail loudly).
    ...(haveChrome ? {} : { channel: 'chrome' as const }),
    launchOptions: haveChrome ? { executablePath: chromePath } : {},
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
    // No service workers / no persisted state between tests.
    serviceWorkers: 'block',
  },

  projects: [
    {
      name: 'desktop',
      testIgnore: /mobile\.spec\.ts$/,
      use: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
    },
    {
      name: 'mobile',
      testMatch: /mobile\.spec\.ts$/,
      use: mobileEmulation,
    },
  ],
});
