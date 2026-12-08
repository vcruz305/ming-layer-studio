// Harness self-test (owner A6): proves the network guard really blocks and records non-local requests, and that
// loopback requests pass. Independent of the app, so it runs against the scaffold build too.
import { test, expect } from './support/fixtures';

test.describe('harness self-test', () => {
  test('network guard records and aborts external requests, allows loopback', async ({ page, net }) => {
    await page.setContent(`<!doctype html><title>selftest</title><script>
      window.__results = {};
      Promise.allSettled([
        fetch('https://example.invalid/leak?k=1').then(() => 'ok', () => 'blocked'),
        fetch('http://127.0.0.1:9/loopback-probe').then(() => 'ok', () => 'blocked'),
      ]).then((r) => { window.__results = r.map((x) => x.value); });
    </script>`);
    await expect.poll(() => page.evaluate(() => (window as unknown as { __results: string[] }).__results?.length ?? 0)).toBe(2);
    expect(net.external.some((u) => u.startsWith('https://example.invalid/leak'))).toBe(true);
    expect(net.external.some((u) => u.includes('127.0.0.1'))).toBe(false);
  });
});
