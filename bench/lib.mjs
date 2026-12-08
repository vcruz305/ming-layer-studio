// Shared Playwright launcher for the B4 bench scripts. Uses the system Chrome (no browser download).
import { chromium } from 'playwright';

export const ORIGIN = process.env.BENCH_ORIGIN ?? 'http://localhost:4177';

export async function launch() {
  return chromium.launch({
    executablePath: '/usr/bin/google-chrome',
    headless: true,
    // Chrome runs as root in this VPS sandbox; the sandbox flag is the only way it starts.
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
}

/** Opens the harness page and waits until the real modules are loaded. */
export async function openHarness(browser, { viewport } = {}) {
  const context = await browser.newContext({ viewport: viewport ?? { width: 1280, height: 800 } });
  const page = await context.newPage();
  page.on('pageerror', (e) => console.error('[pageerror]', e.message));
  page.on('console', (m) => { if (m.type() === 'error') console.error('[console]', m.text()); });
  await page.goto(`${ORIGIN}/harness.html`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__bench && window.__bench.ready === true, null, { timeout: 60000 });
  return { context, page };
}
