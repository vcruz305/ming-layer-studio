import { test, expect, INFERENCE_PATTERN, requestsMatching, APP_ORIGIN } from './support/fixtures';
import { gotoApp, APP_TITLE, DEMO_BUTTON, control } from './support/ui';

test.describe('initial load', () => {
  test('page loads with title, no console errors, no external or inference traffic', async ({ page, net }) => {
    const problems: string[] = [];
    page.on('console', (m) => {
      if (m.type() === 'error') problems.push(`console.error: ${m.text()}`);
    });
    page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));

    await gotoApp(page);
    await page.waitForLoadState('networkidle');

    await expect(page).toHaveTitle(APP_TITLE);
    await expect(control(page, DEMO_BUTTON)).toBeVisible();

    expect(problems, 'console errors / uncaught exceptions on load').toEqual([]);
    expect(net.external, 'external (non-local) requests on load').toEqual([]);
    expect(requestsMatching(net, INFERENCE_PATTERN), 'inference-looking requests before any user action').toEqual([]);
  });

  test('only same-origin requests are made before user interaction (no bridge/CDN/analytics probe)', async ({ page, net }) => {
    await gotoApp(page);
    await page.waitForLoadState('networkidle');
    const offOrigin = net.all.filter((u) => new URL(u).origin !== APP_ORIGIN);
    expect(offOrigin, 'requests to other origins (bridge ports, CDNs, fonts) before interaction').toEqual([]);
  });
});
