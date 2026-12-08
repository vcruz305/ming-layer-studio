import { createServer } from 'node:net';
import { test, expect, APP_ORIGIN, requestsTo, storageDump } from './support/fixtures';
import { gotoApp, openConnectionWizard, fillConnection, runConnectionTest } from './support/ui';
import {
  startBridge, bridgeAvailable, BRIDGE_URL, BRIDGE_BASE, FAKE_API_KEY, BRIDGE_MISSING_MESSAGE, type RunningBridge,
} from './support/bridge';

// Bridge-backed specs share one port: run strictly in order.
test.describe.configure({ mode: 'serial' });

/** A loopback port with nothing listening (bind to 0, read it, close). */
async function closedPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

// Status titles come from ConnectionWizard STATUS_LABEL.
const OK = /^Connected/m;

let bridge: RunningBridge | undefined;
test.afterEach(async () => {
  await bridge?.stop();
  bridge = undefined;
});

test.describe('connection wizard', () => {
  test('wizard opens and makes no bridge request until the user clicks Test', async ({ page, net }) => {
    test.skip(!bridgeAvailable(), BRIDGE_MISSING_MESSAGE);
    bridge = await startBridge({ apiKey: FAKE_API_KEY, allowOrigins: [APP_ORIGIN] });
    await gotoApp(page);
    const dialog = await openConnectionWizard(page);
    await fillConnection(dialog, { baseUrl: BRIDGE_URL, apiKey: FAKE_API_KEY });
    await page.waitForLoadState('networkidle');
    expect(requestsTo(net, BRIDGE_BASE), 'no bridge traffic before user-initiated test').toEqual([]);
  });

  test('success path: correct key against fake bridge reports Connected', async ({ page, net }) => {
    test.skip(!bridgeAvailable(), BRIDGE_MISSING_MESSAGE);
    bridge = await startBridge({ apiKey: FAKE_API_KEY, allowOrigins: [APP_ORIGIN] });
    await gotoApp(page);
    const dialog = await openConnectionWizard(page);
    await fillConnection(dialog, { baseUrl: BRIDGE_URL, apiKey: FAKE_API_KEY, protocol: 'ming-bridge' });
    const status = await runConnectionTest(dialog);
    expect(status, `status text: "${status}"`).toMatch(OK);
    expect(requestsTo(net, BRIDGE_BASE).length, 'bridge was contacted').toBeGreaterThan(0);
  });

  test('wrong API key shows "Authentication failed"', async ({ page }) => {
    test.skip(!bridgeAvailable(), BRIDGE_MISSING_MESSAGE);
    bridge = await startBridge({ apiKey: FAKE_API_KEY, allowOrigins: [APP_ORIGIN] });
    await gotoApp(page);
    const dialog = await openConnectionWizard(page);
    await fillConnection(dialog, { baseUrl: BRIDGE_URL, apiKey: 'definitely-wrong-key', protocol: 'ming-bridge' });
    const status = await runConnectionTest(dialog);
    expect(status, `status text: "${status}"`).toMatch(/Authentication failed/);
  });

  test('closed port shows "Endpoint unreachable" (no bridge needed)', async ({ page }) => {
    const port = await closedPort();
    await gotoApp(page);
    const dialog = await openConnectionWizard(page);
    await fillConnection(dialog, { baseUrl: `http://127.0.0.1:${port}/v1`, apiKey: 'x'.repeat(16), protocol: 'ming-bridge' });
    const status = await runConnectionTest(dialog);
    expect(status, `status text: "${status}"`).toMatch(/Endpoint unreachable|Local network access denied/);
  });

  test('bridge CORS allow-list excludes the app origin -> "Endpoint unreachable" with the CORS / --allow-origin hint', async ({ page }) => {
    test.skip(!bridgeAvailable(), BRIDGE_MISSING_MESSAGE);
    bridge = await startBridge({ apiKey: FAKE_API_KEY, allowOrigins: ['https://not-the-app.invalid'] });
    await gotoApp(page);
    const dialog = await openConnectionWizard(page);
    await fillConnection(dialog, { baseUrl: BRIDGE_URL, apiKey: FAKE_API_KEY, protocol: 'ming-bridge' });
    const status = await runConnectionTest(dialog);
    // Browsers hide CORS from script: a blocked cross-origin request is indistinguishable from a closed port,
    // so the app reports one combined status (providers/errors.ts CROSS_ORIGIN_MESSAGE) and names both causes.
    expect(status, `status text: "${status}"`).toMatch(/Endpoint unreachable/);
    expect(status, `status text: "${status}"`).toMatch(/blocked this site \(CORS\)/);
    expect(status, `status text: "${status}"`).toMatch(/--allow-origin list include/);
    expect(status, 'the combined status must not claim a specific cause').not.toMatch(/Blocked by CORS/);
  });

  test('API key never appears in localStorage, sessionStorage, URLs, or console output', async ({ page, net }) => {
    test.skip(!bridgeAvailable(), BRIDGE_MISSING_MESSAGE);
    bridge = await startBridge({ apiKey: FAKE_API_KEY, allowOrigins: [APP_ORIGIN] });
    const consoleText: string[] = [];
    page.on('console', (m) => consoleText.push(m.text()));
    page.on('pageerror', (e) => consoleText.push(e.message));

    await gotoApp(page);
    const dialog = await openConnectionWizard(page);
    await fillConnection(dialog, { baseUrl: BRIDGE_URL, apiKey: FAKE_API_KEY, protocol: 'ming-bridge' });
    const status = await runConnectionTest(dialog);
    expect(status).toMatch(OK);

    // Ask for persistence (endpoint only, never the key) and re-check.
    const remember = dialog.getByLabel(/remember settings/i).first();
    if (await remember.count()) await remember.check().catch(() => undefined);

    const leaks = (where: string, s: string) => (s.includes(FAKE_API_KEY) ? [where] : []);
    const leakList: string[] = [];
    leakList.push(...leaks('storage', await storageDump(page)));
    leakList.push(...leaks('page URL', page.url()));
    leakList.push(...leaks('request URLs', net.all.join('\n')));
    leakList.push(...leaks('console', consoleText.join('\n')));

    // Reload: a memory-only key must not reappear from disk.
    await page.reload();
    await page.waitForLoadState('networkidle');
    leakList.push(...leaks('storage after reload', await storageDump(page)));
    leakList.push(...leaks('URL after reload', page.url()));

    expect(leakList, `API key found in: ${leakList.join(', ')}`).toEqual([]);
  });

  test('the key travels only in the Authorization header, never in a URL query', async ({ page, net }) => {
    test.skip(!bridgeAvailable(), BRIDGE_MISSING_MESSAGE);
    bridge = await startBridge({ apiKey: FAKE_API_KEY, allowOrigins: [APP_ORIGIN] });
    await gotoApp(page);
    const dialog = await openConnectionWizard(page);
    await fillConnection(dialog, { baseUrl: BRIDGE_URL, apiKey: FAKE_API_KEY, protocol: 'ming-bridge' });
    await runConnectionTest(dialog);
    const bridgeUrls = requestsTo(net, BRIDGE_BASE);
    expect(bridgeUrls.length).toBeGreaterThan(0);
    expect(bridgeUrls.filter((u) => new URL(u).search !== '' || u.includes(FAKE_API_KEY))).toEqual([]);
  });
});
