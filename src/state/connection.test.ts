// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const KEY = 'sk-test-KEY-never-persist-0123456789';

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    data,
    storage: {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: vi.fn((k: string, v: string) => void data.set(k, v)),
      removeItem: vi.fn((k: string) => void data.delete(k)),
    },
  };
}

async function loadStore() {
  vi.resetModules();
  return (await import('./connection')).useConnection;
}

describe('connection store (A1)', () => {
  let fetchSpy: ReturnType<typeof vi.fn>;
  let mem: ReturnType<typeof memoryStorage>;

  beforeEach(() => {
    mem = memoryStorage();
    vi.stubGlobal('localStorage', mem.storage);
    fetchSpy = vi.fn(async () => {
      throw new TypeError('fetch should not run');
    });
    vi.stubGlobal('fetch', fetchSpy);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('makes no network calls on load', async () => {
    await loadStore();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('defaults to persist=false and writes nothing while persistence is off', async () => {
    const useConnection = await loadStore();
    expect(useConnection.getState().persist).toBe(false);
    useConnection.getState().setEndpoint('design', { baseUrl: 'http://127.0.0.1:9001/v1', apiKey: KEY });
    useConnection.getState().setShared(true);
    expect(mem.storage.setItem).not.toHaveBeenCalled();
    expect(mem.data.size).toBe(0);
  });

  it('keeps the API key in memory and never writes it to storage, even when persisting', async () => {
    const useConnection = await loadStore();
    useConnection.getState().setPersist(true);
    useConnection.getState().setEndpoint('design', { baseUrl: 'http://127.0.0.1:9001/v1', apiKey: KEY });
    expect(useConnection.getState().design.apiKey).toBe(KEY); // memory only
    const raw = mem.data.get('mls.connection') ?? '';
    expect(raw).toContain('http://127.0.0.1:9001/v1');
    expect(raw).not.toContain(KEY);
    expect(raw).not.toMatch(/apiKey/);
  });

  it('restores persisted endpoint settings on the next load, but never a key', async () => {
    const first = await loadStore();
    first.getState().setPersist(true);
    first.getState().setEndpoint('layer', { baseUrl: 'http://192.168.1.100:8092/v1', protocol: 'vllm-omni', timeoutMs: 90_000 });
    first.getState().setShared(true);

    const second = await loadStore();
    expect(second.getState().layer.baseUrl).toBe('http://192.168.1.100:8092/v1');
    expect(second.getState().layer.protocol).toBe('vllm-omni');
    expect(second.getState().layer.timeoutMs).toBe(90_000);
    expect(second.getState().shared).toBe(true);
    expect(second.getState().design.apiKey).toBeUndefined();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('clears stored settings when persistence is turned off', async () => {
    const useConnection = await loadStore();
    useConnection.getState().setPersist(true);
    expect(mem.data.has('mls.connection')).toBe(true);
    useConnection.getState().setPersist(false);
    expect(mem.data.has('mls.connection')).toBe(false);
  });

  it('ignores corrupt or hostile stored values and falls back to defaults', async () => {
    mem.data.set('mls.connection', JSON.stringify({ v: 1, design: { baseUrl: 'x'.repeat(400), protocol: 'evil', timeoutMs: 1e12 } }));
    const useConnection = await loadStore();
    expect(useConnection.getState().design.baseUrl).toBe('http://127.0.0.1:8091/v1');
    expect(useConnection.getState().design.protocol).toBe('ming-bridge');
    expect(useConnection.getState().design.timeoutMs).toBeLessThanOrEqual(3_600_000);
  });

  it('test() is user-initiated and records a classified result', async () => {
    const useConnection = await loadStore();
    useConnection.getState().setEndpoint('design', { baseUrl: 'http://127.0.0.1:1/v1', protocol: 'ming-bridge' });
    const res = await useConnection.getState().test('design');
    expect(fetchSpy).toHaveBeenCalled();
    expect(res.ok).toBe(false);
    expect(res.status).toBe('unreachable');
    expect(useConnection.getState().lastTest.design).toEqual(res);
  });
});
