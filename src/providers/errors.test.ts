// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { classifyFetchError, ProviderError, refineLnaStatus } from './errors';
import { normalizeBaseUrl } from './net';
import { addressSpaceOfUrl, targetAddressSpaceFor } from './space';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const PAGE = { href: 'https://vcruz305.github.io/ming-layer-studio/', protocol: 'https:', origin: 'https://vcruz305.github.io' };

describe('address space (Chrome LNA ranges)', () => {
  it('classifies loopback, local (RFC1918, link-local, .local, ULA) and public hosts', () => {
    const cases: [string, string][] = [
      ['http://127.0.0.1:8091/v1', 'loopback'],
      ['http://localhost:8091/v1', 'loopback'],
      ['http://[::1]:8091/v1', 'loopback'],
      ['http://192.168.1.100:8091/v1', 'local'],
      ['http://10.0.0.5/v1', 'local'],
      ['http://172.20.1.1/v1', 'local'],
      ['http://172.32.1.1/v1', 'public'],
      ['http://gpu-box.local:8091/v1', 'local'],
      ['https://ming.example.com/v1', 'public'],
    ];
    for (const [url, space] of cases) expect(addressSpaceOfUrl(new URL(url))).toBe(space);
  });

  it('declares targetAddressSpace only for an https page reaching an http local target', () => {
    const page = new URL(PAGE.href);
    expect(targetAddressSpaceFor(new URL('http://192.168.1.100:8091/v1'), page)).toBe('local');
    expect(targetAddressSpaceFor(new URL('http://127.0.0.1:8091/v1'), page)).toBe('loopback');
    expect(targetAddressSpaceFor(new URL('http://127.0.0.1:8091/v1'), new URL('http://localhost:5173/'))).toBeUndefined();
    expect(targetAddressSpaceFor(new URL('https://127.0.0.1:8091/v1'), page)).toBeUndefined();
  });
});

describe('normalizeBaseUrl', () => {
  it('appends /v1 and strips trailing slashes', () => {
    expect(normalizeBaseUrl('http://127.0.0.1:8091')).toBe('http://127.0.0.1:8091/v1');
    expect(normalizeBaseUrl('http://127.0.0.1:8091/v1/')).toBe('http://127.0.0.1:8091/v1');
  });

  it('refuses credentials, query strings and fragments (keys must not travel in URLs)', () => {
    expect(() => normalizeBaseUrl('http://user:pw@127.0.0.1:8091/v1')).toThrow(/credentials/);
    expect(() => normalizeBaseUrl('http://127.0.0.1:8091/v1?api_key=x')).toThrow(/query/);
    expect(() => normalizeBaseUrl('http://127.0.0.1:8091/v1#x')).toThrow(/fragment/);
    expect(() => normalizeBaseUrl('ftp://127.0.0.1/v1')).toThrow(/http/);
    expect(() => normalizeBaseUrl('not a url')).toThrow();
  });
});

describe('classifyFetchError', () => {
  it('passes ProviderError status and hint through', () => {
    const t = classifyFetchError(new ProviderError('auth', 'nope', { hint: 'fix key' }), 'http://x/v1');
    expect(t).toMatchObject({ ok: false, status: 'auth', message: 'nope', hint: 'fix key' });
  });

  it('maps AbortError to timeout', () => {
    const err = new DOMException('aborted', 'AbortError');
    expect(classifyFetchError(err, 'http://127.0.0.1:1/v1').status).toBe('timeout');
  });

  it('maps a same-origin/no-page TypeError to unreachable (connection refused)', () => {
    const t = classifyFetchError(new TypeError('fetch failed'), 'http://127.0.0.1:1/v1');
    expect(t.status).toBe('unreachable');
    expect(t.hint).toMatch(/bridge/);
  });

  it('flags mixed content: https page to a plain-http public host', () => {
    vi.stubGlobal('location', PAGE);
    const t = classifyFetchError(new TypeError('Failed to fetch'), 'http://ming.example.com/v1');
    expect(t.status).toBe('mixed-content');
  });

  it('treats a cross-origin TypeError from an https page as one combined unreachable/CORS result', () => {
    vi.stubGlobal('location', PAGE);
    const t = classifyFetchError(new TypeError('Failed to fetch'), 'http://127.0.0.1:8091/v1');
    expect(t.status).toBe('unreachable'); // never 'cors': a refused port looks identical from the page
    expect(t.message).toBe('Could not reach the server, or it blocked this site (CORS)');
    expect(t.hint).toMatch(/is the bridge running on http:\/\/127\.0\.0\.1:8091/);
    expect(t.hint).toMatch(/--allow-origin list include https:\/\/vcruz305\.github\.io/);
  });

  it('gives the same combined result for a closed loopback port seen from a local dev page', () => {
    vi.stubGlobal('location', { href: 'http://localhost:5173/', protocol: 'http:', origin: 'http://localhost:5173' });
    const t = classifyFetchError(new TypeError('Failed to fetch'), 'http://127.0.0.1:1/v1');
    expect(t.status).toBe('unreachable');
    expect(t.message).toMatch(/or it blocked this site \(CORS\)/);
    expect(t.hint).toMatch(/http:\/\/localhost:5173/);
  });

  it('maps unknown errors to bad-response with the original message', () => {
    expect(classifyFetchError(new Error('boom'), 'http://x/v1')).toMatchObject({ status: 'bad-response', message: 'boom' });
  });
});

describe('refineLnaStatus', () => {
  it('upgrades a local-target failure from an https page to lna-denied when the permission is denied', async () => {
    vi.stubGlobal('location', PAGE);
    const query = vi.fn(async (d: { name: string }) => ({ state: d.name === 'loopback-network' ? 'denied' : 'prompt' }));
    vi.stubGlobal('navigator', { permissions: { query } });
    const base = classifyFetchError(new TypeError('Failed to fetch'), 'http://127.0.0.1:8091/v1');
    const refined = await refineLnaStatus(base, 'http://127.0.0.1:8091/v1/health');
    expect(refined.status).toBe('lna-denied');
    expect(query).toHaveBeenCalledWith({ name: 'loopback-network' });
  });

  it('leaves the result alone when permissions are unsupported', async () => {
    vi.stubGlobal('location', PAGE);
    vi.stubGlobal('navigator', {});
    const base = classifyFetchError(new TypeError('Failed to fetch'), 'http://192.168.1.100:8091/v1');
    expect((await refineLnaStatus(base, 'http://192.168.1.100:8091/v1')).status).toBe('unreachable');
  });

  it('reports lna-denied from the combined local-network-access name when that is the one denied', async () => {
    vi.stubGlobal('location', PAGE);
    const query = vi.fn(async (d: { name: string }) => ({ state: d.name === 'local-network-access' ? 'denied' : 'prompt' }));
    vi.stubGlobal('navigator', { permissions: { query } });
    const base = classifyFetchError(new TypeError('Failed to fetch'), 'http://192.168.1.100:8091/v1');
    expect((await refineLnaStatus(base, 'http://192.168.1.100:8091/v1')).status).toBe('lna-denied');
    expect(query).toHaveBeenCalledWith({ name: 'local-network' });
  });

  it('keeps the combined result when every probe is prompt or unknown', async () => {
    vi.stubGlobal('location', PAGE);
    const query = vi.fn(async (_d: { name: string }): Promise<{ state: string }> => {
      throw new TypeError("Failed to execute 'query' on 'Permissions': Unknown permission name");
    });
    vi.stubGlobal('navigator', { permissions: { query } });
    const base = classifyFetchError(new TypeError('Failed to fetch'), 'http://127.0.0.1:8091/v1');
    const out = await refineLnaStatus(base, 'http://127.0.0.1:8091/v1');
    expect(out.status).toBe('unreachable');
    expect(out.message).toBe(base.message);
    expect(query.mock.calls.map((c) => c[0].name)).toEqual(['loopback-network', 'local-network-access']);
  });

  it('does nothing without a browser page', async () => {
    const base = classifyFetchError(new TypeError('x'), 'http://127.0.0.1:1/v1');
    expect((await refineLnaStatus(base, 'http://127.0.0.1:1/v1')).status).toBe('unreachable');
  });
});
