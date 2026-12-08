// @vitest-environment node
// Real VTracer WASM in node: trace output, transparency, worker protocol, presets, timing.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { initSync } from './vendor/vtracer/ming_vtracer_wasm.js';
import { accentLayerChecks, decodePng, rasterizeSvgPaths, synthLogo } from './testutil';
import { PRESETS, finalizeMarkup, traceSize } from './index';
import { traceRequest } from '../workers/vectorize.worker';

const WASM = fileURLToPath(new URL('./vendor/vtracer/ming_vtracer_wasm_bg.wasm', import.meta.url));
const ACCENT_LAYER = fileURLToPath(new URL('../../public/demos/product-ad/layers/02-accent-shapes.png', import.meta.url));

beforeAll(() => {
  initSync({ module: readFileSync(WASM) });
});

/** Absolute bounding box of every coordinate pair in every <path d>. Requires optimize: 0 (absolute). */
function pathBoxes(svg: string): { fill: string; minX: number; minY: number; maxX: number; maxY: number }[] {
  const out: { fill: string; minX: number; minY: number; maxX: number; maxY: number }[] = [];
  for (const m of svg.matchAll(/<path d="([^"]+)"[^>]*fill="([^"]+)"/g)) {
    const nums = (m[1].match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i + 1 < nums.length; i += 2) {
      minX = Math.min(minX, nums[i]);
      maxX = Math.max(maxX, nums[i]);
      minY = Math.min(minY, nums[i + 1]);
      maxY = Math.max(maxY, nums[i + 1]);
    }
    out.push({ fill: m[2], minX, minY, maxX, maxY });
  }
  return out;
}

async function trace(w: number, h: number, rgba: Uint8Array, params: Record<string, number | string | boolean>) {
  const res = await traceRequest({ id: 1, rgba: rgba.slice().buffer, w, h, params });
  if (!res.ok) throw new Error(res.error);
  return res;
}

describe('vtracer wasm (node)', () => {
  it('traces a transparent-background logo into real paths with no background shape', async () => {
    const w = 128, h = 128;
    const res = await trace(w, h, synthLogo(w, h), { optimize: 0 });
    expect(res.pathCount).toBeGreaterThanOrEqual(2);
    expect(res.markup).not.toMatch(/<rect\b/);
    const boxes = pathBoxes(res.markup);
    expect(boxes.length).toBe(res.pathCount);
    for (const b of boxes) {
      const coversCanvas = b.minX <= 1 && b.minY <= 1 && b.maxX >= w - 1 && b.maxY >= h - 1;
      expect(coversCanvas, `full-canvas path ${b.fill}: ${JSON.stringify(b)}`).toBe(false);
    }
    // the red rectangle and blue disc are present with their own colours
    expect(res.markup).toMatch(/fill="#DC1E1E"/i);
    expect(res.markup).toMatch(/fill="#1E3CDC"/i);
  });

  it('transparent top band stays empty (opaque blue starts at y=20)', async () => {
    const w = 96, h = 96;
    const rgba = new Uint8Array(w * h * 4);
    for (let y = 20; y < h; y++) for (let x = 0; x < w; x++) rgba.set([20, 80, 200, 255], (y * w + x) * 4);
    const res = await trace(w, h, rgba, { optimize: 0 });
    const boxes = pathBoxes(res.markup);
    expect(boxes.length).toBeGreaterThanOrEqual(1);
    for (const b of boxes) expect(b.minY).toBeGreaterThanOrEqual(18);
  });

  it('a small transparent corner (below vtracer keying threshold) is not filled', async () => {
    // Opaque everywhere except a 10x10 top-right corner (x 86..95, y 0..9). Vtracer's own keying only
    // triggers on the sampled rows, so this case is what the wrapper's background handling is for.
    const w = 96, h = 96;
    const rgba = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (x >= 86 && y < 10) continue;
      rgba.set([20, 80, 200, 255], (y * w + x) * 4);
    }
    const res = await trace(w, h, rgba, { optimize: 0 });
    expect(res.pathCount).toBeGreaterThanOrEqual(1);
    // No coordinate may fall strictly inside the transparent notch (1px slack for anti-aliasing).
    for (const m of res.markup.matchAll(/<path d="([^"]+)"/g)) {
      const nums = (m[1].match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
      for (let i = 0; i + 1 < nums.length; i += 2) {
        const x = nums[i], y = nums[i + 1];
        expect(x > 87 && y < 8, `point (${x},${y}) inside transparent corner`).toBe(false);
      }
    }
  });

  it('a fully transparent image yields no paths and no background', async () => {
    const w = 32, h = 32;
    const res = await trace(w, h, new Uint8Array(w * h * 4), {});
    expect(res.pathCount).toBe(0);
  });

  it('rejects a bad buffer size and bad options through the worker protocol', async () => {
    const bad = await traceRequest({ id: 2, rgba: new ArrayBuffer(10), w: 4, h: 4, params: {} });
    expect(bad.ok).toBe(false);
    const badOpt = await traceRequest({ id: 3, rgba: new ArrayBuffer(4 * 4 * 4), w: 4, h: 4, params: { colormode: 'neon' } });
    expect(badOpt.ok).toBe(false);
    if (!badOpt.ok) expect(badOpt.error).toContain('neon');
  });

  it('every preset produces genuine paths on the logo fixture', async () => {
    const w = 128, h = 128;
    const rgba = synthLogo(w, h);
    for (const [name, preset] of Object.entries(PRESETS)) {
      const res = await trace(w, h, rgba, preset.params);
      expect(res.pathCount, `preset ${name}`).toBeGreaterThanOrEqual(2);
      expect(res.markup, `preset ${name}`).not.toMatch(/<rect\b/);
    }
  });

  it('cutout (mosaic) mode also drops the background', async () => {
    const w = 128, h = 128;
    const res = await trace(w, h, synthLogo(w, h), { hierarchical: 'cutout', optimize: 0 });
    expect(res.pathCount).toBeGreaterThanOrEqual(2);
    for (const b of pathBoxes(res.markup)) {
      expect(b.minX <= 1 && b.minY <= 1 && b.maxX >= 127 && b.maxY >= 127, JSON.stringify(b)).toBe(false);
    }
  });

  it('measures trace time on a 1024x1024 transparent test image', async () => {
    const w = 1024, h = 1024;
    const rgba = synthLogo(w, h);
    const t0 = performance.now();
    const res = await trace(w, h, rgba, PRESETS.logo.params);
    const wall = performance.now() - t0;
    // eslint-disable-next-line no-console
    console.log(`[A4] 1024x1024 logo preset: paths=${res.pathCount} bytes=${res.bytes} trace_ms=${res.ms.toFixed(1)} wall_ms=${wall.toFixed(1)}`);
    expect(res.pathCount).toBeGreaterThanOrEqual(2);
    expect(res.ms).toBeGreaterThan(0);
  });
});

describe('semi-transparent fills (regression: notch + dark fragments)', () => {
  // Source fill alpha is a 122..134 plateau (straddling the old 128 cut), like the product-ad accent layer's coral
  // lower band. Interior pixels are solid fill and must be traced as solid; with a 128 cut they were carved out.
  it('a disc whose alpha plateau straddles 128 is traced without holes in its interior', async () => {
    const w = 96, h = 96, cx = 48, cy = 48, R = 36;
    const rgba = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (Math.hypot(x + 0.5 - cx, y + 0.5 - cy) >= R) continue;
      rgba.set([255, 160, 140, 122 + ((x * 7 + y * 13) % 13)], (y * w + x) * 4);
    }
    const res = await trace(w, h, rgba, PRESETS.logo.params);
    const painted = rasterizeSvgPaths(res.markup, w, h);
    let interior = 0, holes = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (Math.hypot(x + 0.5 - cx, y + 0.5 - cy) >= R - 3) continue;
      interior++;
      if (painted[(y * w + x) * 4 + 3] !== 255) holes++;
    }
    expect(holes, `${holes}/${interior} interior pixels missing from the trace`).toBe(0);
  });
});

describe('product-ad accent-shapes layer (real demo asset, every preset)', () => {
  const src = decodePng(readFileSync(ACCENT_LAYER));

  it('decodes the asset as 1152x864 RGBA', () => {
    expect(src.w).toBe(1152);
    expect(src.h).toBe(864);
  });

  for (const [name, preset] of Object.entries(PRESETS)) {
    it(`${name}: coral fill has no notch, the shadow is not reduced to a dot, nothing dark paints over the coral`, async () => {
      const res = await traceRequest({ id: 1, rgba: src.rgba.slice().buffer, w: src.w, h: src.h, params: preset.params });
      if (!res.ok) throw new Error(res.error);
      const fin = finalizeMarkup(res.markup, { x: 0, y: 0, w: src.w, h: src.h }, src.w, src.h);
      const c = accentLayerChecks(fin.markup, src);
      expect(c.coralTotal).toBeGreaterThan(10000);
      expect(c.coralCoverage, `${name}: coral interior coverage`).toBeGreaterThanOrEqual(0.995);
      expect(c.coralBandCoverage, `${name}: coral lower-edge band coverage (notch)`).toBeGreaterThanOrEqual(0.995);
      expect(c.coralDark, `${name}: dark pixels painted over coral`).toBe(0);
      expect(c.shadowTotal).toBeGreaterThan(500);
      expect(c.shadowCoverage, `${name}: shadow under the orange ring coverage`).toBeGreaterThanOrEqual(0.9);
      expect(c.colourPsnr, `${name}: colour PSNR`).toBeGreaterThanOrEqual(25);
    });
  }
});

describe('finalizeMarkup / traceSize', () => {
  it('strips the outer <svg> and scales trace px to layer-local bounds', () => {
    const traced = '<svg version="1.1" xmlns="http://www.w3.org/2000/svg" width="128" height="64"><path d="M0 0L10 0Z" fill="#000000"/></svg>';
    const fin = finalizeMarkup(traced, { x: 5, y: 5, w: 256, h: 64 }, 128, 64);
    expect(fin.markup.startsWith('<g transform="scale(2 1)">')).toBe(true);
    expect(fin.markup).not.toContain('<svg');
    expect(fin.pathCount).toBe(1);
  });

  it('no scale wrapper when traced at native size', () => {
    const fin = finalizeMarkup('<svg width="4" height="4"><path d="M0 0Z" fill="#000"/></svg>', { x: 0, y: 0, w: 4, h: 4 }, 4, 4);
    expect(fin.markup).toBe('<path d="M0 0Z" fill="#000"/>');
  });

  it('downscales only above 2048 px on the longest side', () => {
    expect(traceSize(1000, 500)).toEqual({ w: 1000, h: 500, downscaled: false });
    expect(traceSize(4096, 2048)).toEqual({ w: 2048, h: 1024, downscaled: true });
    expect(traceSize(2048, 8000).downscaled).toBe(true);
  });
});

describe('worker protocol', () => {
  it('posts a result for a request through the real worker module', async () => {
    // The worker module assigns self.onmessage and calls self.postMessage; emulate that scope.
    const g = globalThis as unknown as { self?: unknown; postMessage?: (m: unknown) => void; onmessage?: (e: { data: unknown }) => void };
    const posted: unknown[] = [];
    g.self = globalThis;
    g.postMessage = (m: unknown) => posted.push(m);
    vi.resetModules();
    // Fresh module graph: instantiate the glue again before the worker's init() runs.
    const glue = await import('./vendor/vtracer/ming_vtracer_wasm.js');
    glue.initSync({ module: readFileSync(WASM) });
    await import('../workers/vectorize.worker');
    expect(typeof g.onmessage).toBe('function');
    const w = 64, h = 64;
    g.onmessage!({ data: { id: 7, rgba: synthLogo(w, h).slice().buffer, w, h, params: PRESETS.logo.params } });
    for (let i = 0; i < 200 && posted.length === 0; i++) await new Promise((r) => setTimeout(r, 10));
    expect(posted.length).toBe(1);
    const msg = posted[0] as { id: number; ok: boolean; markup: string; pathCount: number; bytes: number; ms: number };
    expect(msg.id).toBe(7);
    expect(msg.ok).toBe(true);
    expect(msg.pathCount).toBeGreaterThanOrEqual(2);
    expect(msg.markup).toContain('<path');
    expect(msg.bytes).toBe(new TextEncoder().encode(msg.markup).length);
    expect(msg.ms).toBeGreaterThanOrEqual(0);
  });
});
