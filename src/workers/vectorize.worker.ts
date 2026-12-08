// Vectorization Web Worker (owner A4). Loads the vendored vtracer WASM once and traces RGBA
// pixels to SVG. Protocol (see src/vectorization/index.ts):
//   request  { id, rgba: ArrayBuffer (transferred), w, h, params }
//   response { id, ok: true,  markup, pathCount, bytes, ms }  |  { id, ok: false, error }
import init, { trace } from '../vectorization/vendor/vtracer/ming_vtracer_wasm.js';
import wasmUrl from '../vectorization/vendor/vtracer/ming_vtracer_wasm_bg.wasm?url';

export interface TraceRequest {
  id: number;
  rgba: ArrayBuffer;
  w: number;
  h: number;
  params: Record<string, number | string | boolean>;
}

export type TraceResponse =
  | { id: number; ok: true; markup: string; pathCount: number; bytes: number; ms: number }
  | { id: number; ok: false; error: string };

let ready: Promise<void> | null = null;

/** Instantiate the WASM module once per worker (idempotent; safe to call concurrently). */
export function ensureWasm(source?: unknown): Promise<void> {
  if (!ready) {
    ready = (async () => {
      await init({ module_or_path: source ?? wasmUrl });
    })();
    ready.catch(() => {
      ready = null;
    });
  }
  return ready;
}

/** Runs one trace. Pure apart from the wasm call; used by the worker and by node tests. */
export async function traceRequest(req: TraceRequest): Promise<TraceResponse> {
  try {
    await ensureWasm();
    const rgba = new Uint8Array(req.rgba);
    if (rgba.length !== req.w * req.h * 4) throw new Error('rgba size does not match w*h*4');
    const t0 = performance.now();
    const markup = trace(rgba, req.w, req.h, JSON.stringify(req.params ?? {}));
    const ms = performance.now() - t0;
    const pathCount = (markup.match(/<path\b/g) ?? []).length;
    return { id: req.id, ok: true, markup, pathCount, bytes: new TextEncoder().encode(markup).length, ms };
  } catch (e) {
    return { id: req.id, ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

interface WorkerScope {
  onmessage: ((e: MessageEvent<TraceRequest>) => void) | null;
  postMessage(msg: TraceResponse): void;
}

// Only wire the message handler when actually running as a worker (tests import traceRequest directly).
if (typeof self !== 'undefined' && typeof (self as unknown as WorkerScope).postMessage === 'function') {
  const scope = self as unknown as WorkerScope;
  scope.onmessage = (e: MessageEvent<TraceRequest>) => {
    void traceRequest(e.data).then((res) => scope.postMessage(res));
  };
}
