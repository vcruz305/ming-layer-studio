// Bridge self-test (owner A6): drives bridge/ming_bridge.py --fake directly over HTTP (no UI) to verify the
// launcher flags and the bridge's auth / Origin / preflight gates that the UI specs depend on.
import { test, expect, APP_ORIGIN } from './support/fixtures';
import { startBridge, bridgeAvailable, BRIDGE_MISSING_MESSAGE, BRIDGE_BASE, FAKE_API_KEY, type RunningBridge } from './support/bridge';

test.describe.configure({ mode: 'serial' });

let bridge: RunningBridge | undefined;
test.afterEach(async () => {
  await bridge?.stop();
  bridge = undefined;
});

const BASE = BRIDGE_BASE;

test.describe('bridge gates (direct HTTP, no UI)', () => {
  test('auth, Origin allow-list and preflight behave as the connection specs expect', async ({ request }) => {
    test.skip(!bridgeAvailable(), BRIDGE_MISSING_MESSAGE);
    bridge = await startBridge({ apiKey: FAKE_API_KEY, allowOrigins: [APP_ORIGIN] });

    // 1. no key -> 401 (auth)
    const noKey = await request.get(`${BASE}/v1/health`, { headers: { Origin: APP_ORIGIN } });
    expect(noKey.status()).toBe(401);

    // 2. wrong key -> 401
    const wrong = await request.get(`${BASE}/v1/health`, { headers: { Origin: APP_ORIGIN, Authorization: 'Bearer nope-nope-nope-nope' } });
    expect(wrong.status()).toBe(401);

    // 3. right key + allowed origin -> 200 and exact ACAO echo (never '*')
    const ok = await request.get(`${BASE}/v1/health`, { headers: { Origin: APP_ORIGIN, Authorization: `Bearer ${FAKE_API_KEY}` } });
    expect(ok.status()).toBe(200);
    expect(ok.headers()['access-control-allow-origin']).toBe(APP_ORIGIN);
    const health = await ok.json();
    expect(JSON.stringify(health)).not.toContain(FAKE_API_KEY);

    // 4. disallowed origin -> 403 (browser surfaces this as a CORS failure)
    const bad = await request.get(`${BASE}/v1/health`, { headers: { Origin: 'https://not-the-app.invalid', Authorization: `Bearer ${FAKE_API_KEY}` } });
    expect(bad.status()).toBe(403);
    expect(bad.headers()['access-control-allow-origin']).toBeUndefined();

    // 5. preflight from allowed origin: no key needed, allows Authorization + Content-Type
    const pre = await request.fetch(`${BASE}/v1/chat/completions`, {
      method: 'OPTIONS',
      headers: {
        Origin: APP_ORIGIN,
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'authorization, content-type',
      },
    });
    expect(pre.status()).toBeLessThan(300);
    expect((pre.headers()['access-control-allow-headers'] ?? '').toLowerCase()).toContain('authorization');
    expect(pre.headers()['access-control-allow-origin']).toBe(APP_ORIGIN);

    // 6. Host header not loopback (DNS-rebinding guard) -> rejected
    const rebind = await request.get(`${BASE}/v1/health`, { headers: { Host: 'evil.example:8799', Origin: APP_ORIGIN, Authorization: `Bearer ${FAKE_API_KEY}` } });
    expect(rebind.status()).toBeGreaterThanOrEqual(400);
  });

  test('origin on another loopback port is rejected (exact-origin match, not host-only)', async ({ request }) => {
    // Expected: 403. Current bridge (A1) treats any origin with a loopback hostname as same-origin
    // (bridge/ming_bridge.py _gate: same_origin compares host only), so this test is expected to FAIL until fixed.
    test.skip(!bridgeAvailable(), BRIDGE_MISSING_MESSAGE);
    bridge = await startBridge({ apiKey: FAKE_API_KEY });
    const r = await request.get(`${BASE}/v1/health`, { headers: { Origin: 'http://127.0.0.1:9999', Authorization: `Bearer ${FAKE_API_KEY}` } });
    expect(r.status(), 'foreign loopback-port origin must not be served').toBe(403);
    const pre = await request.get(`${BASE}/v1/health`, { headers: { Origin: APP_ORIGIN, Authorization: `Bearer ${FAKE_API_KEY}` } });
    expect(pre.status(), 'preview origin without --allow-origin (not in defaults)').toBe(403);
  });
});
