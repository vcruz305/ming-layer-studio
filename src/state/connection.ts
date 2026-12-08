// Connection store (A1). API keys are memory-only. Endpoint settings and `shared` persist to localStorage
// 'mls.connection' ONLY while persist === true (and never the key). No network calls happen on load;
// connection tests run only when the user asks (test()).
import { create } from 'zustand';
import type { ConnTest, EndpointConfig, Protocol } from '../types';
import type { ConnectionState } from './contract';
import { classifyFetchError, createProvider, DEFAULT_DESIGN_ENDPOINT, DEFAULT_LAYER_ENDPOINT } from '../providers';

export const STORAGE_KEY = 'mls.connection';

type PersistedEndpoint = Pick<EndpointConfig, 'baseUrl' | 'protocol' | 'model' | 'timeoutMs'>;
interface PersistedShape { v: 1; design: PersistedEndpoint; layer: PersistedEndpoint; shared: boolean }

const PROTOCOLS: Protocol[] = ['vllm-omni', 'openai-images', 'ming-bridge'];

function storage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

function pickEndpoint(cfg: EndpointConfig): PersistedEndpoint {
  // Explicit field list: apiKey can never be written, even if a patch sneaks one in.
  return { baseUrl: cfg.baseUrl, protocol: cfg.protocol, model: cfg.model, timeoutMs: cfg.timeoutMs };
}

function sanitizeEndpoint(v: unknown, fallback: EndpointConfig): EndpointConfig {
  if (!v || typeof v !== 'object') return fallback;
  const o = v as Record<string, unknown>;
  const protocol = PROTOCOLS.includes(o.protocol as Protocol) ? (o.protocol as Protocol) : fallback.protocol;
  const baseUrl = typeof o.baseUrl === 'string' && o.baseUrl.length <= 300 ? o.baseUrl : fallback.baseUrl;
  const model = typeof o.model === 'string' && o.model.length <= 200 ? o.model : fallback.model;
  const t = typeof o.timeoutMs === 'number' && Number.isFinite(o.timeoutMs) ? o.timeoutMs : fallback.timeoutMs;
  return { baseUrl, protocol, model, timeoutMs: Math.min(3_600_000, Math.max(1_000, t)) };
}

function readPersisted(): { design: EndpointConfig; layer: EndpointConfig; shared: boolean } | null {
  const s = storage();
  if (!s) return null;
  let raw: string | null;
  try {
    raw = s.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<PersistedShape>;
    return {
      design: sanitizeEndpoint(v.design, DEFAULT_DESIGN_ENDPOINT),
      layer: sanitizeEndpoint(v.layer, DEFAULT_LAYER_ENDPOINT),
      shared: v.shared === true,
    };
  } catch {
    return null;
  }
}

function writePersisted(state: Pick<ConnectionState, 'design' | 'layer' | 'shared'>): void {
  const s = storage();
  if (!s) return;
  const shape: PersistedShape = {
    v: 1,
    design: pickEndpoint(state.design),
    layer: pickEndpoint(state.layer),
    shared: state.shared,
  };
  try {
    s.setItem(STORAGE_KEY, JSON.stringify(shape));
  } catch {
    // quota or privacy mode: settings stay in memory only
  }
}

function clearPersisted(): void {
  try {
    storage()?.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}

const stored = readPersisted();

export const useConnection = create<ConnectionState>()((set, get) => ({
  design: stored?.design ?? DEFAULT_DESIGN_ENDPOINT,
  layer: stored?.layer ?? DEFAULT_LAYER_ENDPOINT,
  shared: stored?.shared ?? false,
  persist: stored !== null,
  lastTest: {},

  setEndpoint(which, patch) {
    set((s) => (which === 'design'
      ? { design: { ...s.design, ...patch }, lastTest: { ...s.lastTest, design: undefined } }
      : { layer: { ...s.layer, ...patch }, lastTest: { ...s.lastTest, layer: undefined } }));
    if (get().persist) writePersisted(get());
  },

  setShared(v) {
    set({ shared: v });
    if (get().persist) writePersisted(get());
  },

  setPersist(v) {
    set({ persist: v });
    if (v) writePersisted(get());
    else clearPersisted();
  },

  async test(which): Promise<ConnTest> {
    const cfg = get()[which];
    let result: ConnTest;
    try {
      result = await createProvider(cfg).testConnection();
    } catch (err) {
      // e.g. an invalid base URL is thrown by the provider constructor
      result = classifyFetchError(err, cfg.baseUrl);
    }
    set((s) => ({ lastTest: { ...s.lastTest, [which]: result } }));
    return result;
  },
}));
