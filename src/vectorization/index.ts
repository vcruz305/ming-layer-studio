// Vectorization entry point (owner A4). Presets, rasterisation of a layer, and the Web Worker
// round-trip to the vendored VTracer WASM. Returned markup is sanitized and in layer-local px.
import type { Layer, RasterData, Rect, VectorData, VectorPreset } from '../types';
import { sanitizeSvgMarkup } from '../export/sanitize';
import type { TraceRequest, TraceResponse } from '../workers/vectorize.worker';

/** Longest side (px) the tracer sees; larger rasters are downscaled and the scale is recorded. */
export const MAX_TRACE_SIDE = 2048;

type ParamMap = Record<string, number | string | boolean>;

/**
 * Parameter keys are the wrapper's option names (src/vectorization/vendor/vtracer/wrapper/src/lib.rs).
 * `simplify: 0` means off. `colormode` is 'color' or 'binary'. `mode` is spline | polygon | pixel.
 */
export const PRESETS: Record<VectorPreset, { label: string; description: string; params: ParamMap }> = {
  logo: {
    label: 'Logo',
    description: 'Crisp, few colours, smooth curves. Logos, icons, flat art with clean edges.',
    params: {
      colormode: 'color', hierarchical: 'stacked', mode: 'spline', filter_speckle: 4, color_precision: 6,
      layer_difference: 16, corner_threshold: 60, length_threshold: 4, max_iterations: 10,
      splice_threshold: 45, simplify: 0, path_precision: 2,
    },
  },
  flat: {
    label: 'Flat colour',
    description: 'Poster-like flat regions with straight edges and fewer nodes.',
    params: {
      colormode: 'color', hierarchical: 'stacked', mode: 'polygon', filter_speckle: 8, color_precision: 5,
      layer_difference: 24, corner_threshold: 60, length_threshold: 4, max_iterations: 10,
      splice_threshold: 45, simplify: 0, path_precision: 2,
    },
  },
  pixel: {
    label: 'Pixel art',
    description: 'Hard pixel-lattice edges for low-resolution pixel art.',
    params: {
      colormode: 'color', hierarchical: 'stacked', mode: 'pixel', filter_speckle: 0, color_precision: 8,
      layer_difference: 4, corner_threshold: 60, length_threshold: 4, max_iterations: 10,
      splice_threshold: 45, simplify: 0, path_precision: 2,
    },
  },
  detailed: {
    label: 'Detailed',
    description: 'Keeps fine detail and small shapes. More paths, bigger files.',
    params: {
      colormode: 'color', hierarchical: 'stacked', mode: 'spline', filter_speckle: 2, color_precision: 8,
      layer_difference: 8, corner_threshold: 50, length_threshold: 3.5, max_iterations: 15,
      splice_threshold: 45, simplify: 0, path_precision: 2,
    },
  },
  photo: {
    label: 'Photo',
    description: 'Heavier speckle filtering and coarse colour layers for photographic input.',
    params: {
      colormode: 'color', hierarchical: 'stacked', mode: 'spline', filter_speckle: 10, color_precision: 8,
      layer_difference: 48, corner_threshold: 180, length_threshold: 4, max_iterations: 10,
      splice_threshold: 45, simplify: 1, path_precision: 1,
    },
  },
};

/** Strip the outer <svg> wrapper, bake in the scale from trace px to layer-local px, and sanitize. */
export function finalizeMarkup(traced: string, bounds: Rect, traceW: number, traceH: number): { markup: string; pathCount: number } {
  const clean = sanitizeSvgMarkup(traced)
    .replace(/^\s*<svg\b[^>]*>/, '')
    .replace(/<\/svg>\s*$/, '')
    .trim();
  const sx = bounds.w / traceW;
  const sy = bounds.h / traceH;
  const scaled = Math.abs(sx - 1) < 1e-9 && Math.abs(sy - 1) < 1e-9
    ? clean
    : `<g transform="scale(${fmt(sx)} ${fmt(sy)})">${clean}</g>`;
  return { markup: scaled, pathCount: (scaled.match(/<path\b/g) ?? []).length };
}

function fmt(n: number): string {
  return String(Math.round(n * 1e6) / 1e6);
}

/** Target size for tracing: keeps aspect, caps the longest side at MAX_TRACE_SIDE. */
export function traceSize(w: number, h: number): { w: number; h: number; downscaled: boolean } {
  const longest = Math.max(w, h);
  if (longest <= MAX_TRACE_SIDE) return { w, h, downscaled: false };
  const k = MAX_TRACE_SIDE / longest;
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)), downscaled: true };
}

async function rasterBlob(r: RasterData, signal?: AbortSignal): Promise<Blob> {
  if (r.blob) return r.blob;
  const res = await fetch(r.url, { signal });
  if (!res.ok) throw new Error(`raster fetch failed: HTTP ${res.status}`);
  return res.blob();
}

/** Decode a layer raster to unpremultiplied RGBA, downscaled to fit the trace size. */
export async function rasterToRgba(r: RasterData, signal?: AbortSignal): Promise<{
  rgba: Uint8ClampedArray; w: number; h: number; srcW: number; srcH: number; downscaled: boolean;
}> {
  const bitmap = await createImageBitmap(await rasterBlob(r, signal));
  try {
    const srcW = bitmap.width;
    const srcH = bitmap.height;
    const size = traceSize(srcW, srcH);
    const canvas = new OffscreenCanvas(size.w, size.h);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('2d context unavailable');
    ctx.imageSmoothingQuality = 'high';
    ctx.clearRect(0, 0, size.w, size.h);
    ctx.drawImage(bitmap, 0, 0, size.w, size.h);
    const data = ctx.getImageData(0, 0, size.w, size.h).data;
    return { rgba: data, w: size.w, h: size.h, srcW, srcH, downscaled: size.downscaled };
  } finally {
    bitmap.close();
  }
}

// ---------------------------------------------------------------- worker round-trip

interface Pending { resolve: (r: Extract<TraceResponse, { ok: true }>) => void; reject: (e: Error) => void }

let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<number, Pending>();

function abortError(): Error {
  return new DOMException('Vectorization aborted', 'AbortError');
}

function getWorker(): Worker {
  if (worker) return worker;
  const w = new Worker(new URL('../workers/vectorize.worker.ts', import.meta.url), { type: 'module' });
  w.onmessage = (e: MessageEvent<TraceResponse>) => {
    const msg = e.data;
    const p = pending.get(msg.id);
    if (!p) return;
    pending.delete(msg.id);
    if (msg.ok) p.resolve(msg);
    else p.reject(new Error(msg.error));
  };
  w.onerror = (ev: ErrorEvent) => {
    const err = new Error(ev.message || 'vectorization worker failed');
    resetWorker(err);
  };
  worker = w;
  return w;
}

/** Drops the worker (aborting any running trace) and rejects everything in flight. */
function resetWorker(err: Error): void {
  worker?.terminate();
  worker = null;
  for (const p of pending.values()) p.reject(err);
  pending.clear();
}

function traceInWorker(
  rgba: Uint8ClampedArray, w: number, h: number, params: ParamMap, signal?: AbortSignal,
): Promise<Extract<TraceResponse, { ok: true }>> {
  if (signal?.aborted) return Promise.reject(abortError());
  const id = nextId++;
  const buf = rgba.buffer.slice(rgba.byteOffset, rgba.byteOffset + rgba.byteLength) as ArrayBuffer;
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      // A running WASM call cannot be interrupted; terminating the worker is the only cancel.
      resetWorker(abortError());
    };
    pending.set(id, {
      resolve: (r) => { signal?.removeEventListener('abort', onAbort); resolve(r); },
      reject: (e) => { signal?.removeEventListener('abort', onAbort); reject(e); },
    });
    signal?.addEventListener('abort', onAbort, { once: true });
    const req: TraceRequest = { id, rgba: buf, w, h, params };
    getWorker().postMessage(req, [buf]);
  });
}

/**
 * Trace a layer's raster to vector markup in layer-local px (0..bounds.w × 0..bounds.h).
 * Runs VTracer in a Web Worker; output is sanitized before it is returned.
 */
export async function vectorizeLayer(
  layer: Layer,
  preset: VectorPreset,
  params: ParamMap = {},
  signal?: AbortSignal,
): Promise<VectorData> {
  const p = PRESETS[preset];
  if (!p) throw new Error(`unknown vectorize preset: ${preset}`);
  if (!layer.raster) throw new Error(`layer "${layer.name}" has no raster to trace`);
  const merged: ParamMap = { ...p.params, ...params };
  const img = await rasterToRgba(layer.raster, signal);
  if (signal?.aborted) throw abortError();
  const res = await traceInWorker(img.rgba, img.w, img.h, merged, signal);
  const fin = finalizeMarkup(res.markup, layer.bounds, img.w, img.h);
  return {
    markup: fin.markup,
    pathCount: fin.pathCount,
    bytes: new TextEncoder().encode(fin.markup).length,
    preset,
    params: {
      ...merged,
      source_w: img.srcW,
      source_h: img.srcH,
      traced_w: img.w,
      traced_h: img.h,
      downscaled: img.downscaled,
    },
    ms: res.ms,
  };
}
