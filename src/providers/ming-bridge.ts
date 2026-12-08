// Ming bridge adapter: the vLLM-Omni protocol plus GET /v1/health capabilities (docs/api.md).
import type { Capabilities, ConnTest, EndpointConfig } from '../types';
import { callApi } from './net';
import { classifyFetchError, ProviderError, refineLnaStatus } from './errors';
import { capsForModel } from './chat';
import { VllmOmniProvider, TEST_TIMEOUT_MS } from './vllm-omni';

type Json = Record<string, unknown>;
const asRecord = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});

function capsFromHealth(h: Json): Capabilities {
  const c = asRecord(h.capabilities);
  if (typeof c.generate !== 'boolean') return capsForModel(typeof h.model === 'string' ? h.model : undefined);
  return {
    generate: c.generate === true,
    edit: c.edit === true,
    decompose: c.decompose === true,
    bbox: c.bbox === true,
    rig: c.rig === true,
    maxLayers: typeof c.maxLayers === 'number' ? c.maxLayers : undefined,
    buckets: Array.isArray(c.buckets) ? c.buckets.filter((n): n is number => typeof n === 'number') : undefined,
    notes: Array.isArray(c.notes) ? c.notes.map(String) : [],
  };
}

export class MingBridgeProvider extends VllmOmniProvider {
  constructor(config: EndpointConfig) {
    super(config);
    this.runtimeName = 'ming-bridge';
  }

  private async health(signal?: AbortSignal): Promise<Json> {
    return asRecord(await callApi(this.config, this.base, { method: 'GET', path: '/health', signal, timeoutMs: TEST_TIMEOUT_MS }));
  }

  override async testConnection(signal?: AbortSignal): Promise<ConnTest> {
    const t0 = performance.now();
    const url = `${this.base}/health`;
    try {
      const h = await this.health(signal);
      const served = typeof h.model === 'string' ? h.model : undefined;
      const hints: string[] = [];
      if (served && this.config.model && served !== this.config.model) {
        hints.push(`The bridge serves ${served}; this endpoint is configured for ${this.config.model}.`);
      }
      if (h.fake === true) hints.push('The bridge runs in --fake mode: outputs are synthetic.');
      if (h.busy === true) hints.push('The bridge is busy with another job; a request may wait or get HTTP 503.');
      return {
        ok: true,
        status: 'ok',
        message: `Connected to ${String(h.server ?? 'ming-bridge')} (${String(h.role ?? 'unknown')} role).`,
        latencyMs: Math.round(performance.now() - t0),
        models: served ? [served] : [],
        capabilities: capsFromHealth(h),
        hint: hints.length ? hints.join(' ') : undefined,
      };
    } catch (err) {
      if (err instanceof ProviderError && err.httpStatus === 404) {
        return {
          ok: false,
          status: 'http-error',
          message: 'This endpoint has no /v1/health, so it is not a Ming bridge.',
          hint: "For a plain vLLM-Omni server choose the 'vllm-omni' protocol.",
        };
      }
      return refineLnaStatus(classifyFetchError(err, url), url);
    }
  }

  override async getCapabilities(signal?: AbortSignal): Promise<Capabilities> {
    return capsFromHealth(await this.health(signal));
  }
}
