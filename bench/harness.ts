/// <reference types="vite/client" />
// B4 bench harness: drives the REAL app modules in Chrome (vectorization worker + WASM, SVG/ZIP/ORA/project export).
// Built by bench/vite.bench.config.mjs into bench/dist and driven by bench/run-*.mjs via Playwright.
// Everything that touches pixels runs here, so only compact JSON (and export bytes) leave the page.
import type { DemoManifest, Layer, StudioDoc, SvgExportMode, VectorData, VectorPreset } from '../src/types';
import { vectorizeLayer } from '../src/vectorization';
import { docFromDemo } from '../src/state/importers';
import { exportSvg, validateSvg } from '../src/export/svg';
import { exportFlattenedPng, exportOra, exportZip, loadProject, saveProject } from '../src/export';

const BASE: string = import.meta.env.BASE_URL;
const MODES: SvgExportMode[] = ['raster', 'hybrid', 'vector'];

interface Rgba { w: number; h: number; data: Uint8ClampedArray }

let demoList: DemoManifest[] | null = null;
async function allDemos(): Promise<DemoManifest[]> {
  if (!demoList) {
    const res = await fetch(`${BASE}demos/index.json`);
    if (!res.ok) throw new Error(`index.json HTTP ${res.status}`);
    demoList = ((await res.json()) as { demos: DemoManifest[] }).demos;
  }
  return demoList;
}

async function freshDoc(demoId: string): Promise<StudioDoc> {
  const m = (await allDemos()).find((d) => d.id === demoId);
  if (!m) throw new Error('unknown demo ' + demoId);
  return docFromDemo(m, `${BASE}demos/${demoId}/`);
}

// ---------------------------------------------------------------- pixel helpers

async function decodeBlob(blob: Blob, w: number, h: number): Promise<Rgba> {
  const bmp = await createImageBitmap(blob);
  try {
    if (bmp.width !== w || bmp.height !== h) throw new Error(`size mismatch ${bmp.width}x${bmp.height} vs ${w}x${h}`);
    const c = new OffscreenCanvas(w, h);
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('no 2d context');
    ctx.drawImage(bmp, 0, 0);
    return { w, h, data: ctx.getImageData(0, 0, w, h).data };
  } finally {
    bmp.close();
  }
}

async function layerRef(layer: Layer): Promise<Rgba> {
  const r = layer.raster;
  if (!r) throw new Error(`layer ${layer.name} has no raster`);
  const res = await fetch(r.url);
  if (!res.ok) throw new Error(`fetch ${r.url} HTTP ${res.status}`);
  return decodeBlob(await res.blob(), layer.bounds.w, layer.bounds.h);
}

function loadImg(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('image failed to load: ' + url.slice(0, 120)));
    img.src = url;
  });
}

/** Rasterize a traced markup fragment at layer size, through an <img> SVG like the workspace does. */
async function svgRgba(markup: string, w: number, h: number): Promise<Rgba> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${markup}</svg>`;
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const img = await loadImg(url);
    const c = new OffscreenCanvas(w, h);
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('no 2d context');
    ctx.drawImage(img, 0, 0, w, h);
    return { w, h, data: ctx.getImageData(0, 0, w, h).data };
  } finally {
    URL.revokeObjectURL(url);
  }
}

const round = (x: number, d: number) => Math.round(x * 10 ** d) / 10 ** d;

/**
 * Reconstruction quality of `out` against `ref`.
 * PSNR: RGBA channels (unpremultiplied, 0..255), over pixels where the reference alpha > 0; capped at 100 dB.
 * IoU: alpha masks at threshold 128 (ref >= 128 vs out >= 128). fp/miss: pixels only in out / only in ref.
 */
function metrics(ref: Rgba, out: Rgba) {
  const a = ref.data;
  const b = out.data;
  let n = 0;
  let se = 0;
  let nc = 0;
  let seC = 0;
  let inter = 0;
  let uni = 0;
  let fp = 0;
  let miss = 0;
  let refOpaque = 0;
  for (let i = 0; i < a.length; i += 4) {
    const ra = a[i + 3];
    const oa = b[i + 3];
    if (ra > 0) {
      n++;
      for (let c = 0; c < 4; c++) {
        const d = a[i + c] - b[i + c];
        se += d * d;
      }
    }
    const A = ra >= 128;
    const B = oa >= 128;
    if (A && B) {
      // colour error on pixels both masks call opaque: isolates clustering error from alpha error
      nc++;
      for (let c = 0; c < 3; c++) {
        const d = a[i + c] - b[i + c];
        seC += d * d;
      }
    }
    if (A) refOpaque++;
    if (A && B) inter++;
    if (A || B) uni++;
    if (B && !A) fp++;
    if (A && !B) miss++;
  }
  const mse = n ? se / (4 * n) : 0;
  const psnr = n === 0 ? null : mse === 0 ? 100 : round(10 * Math.log10((255 * 255) / mse), 2);
  const mseC = nc ? seC / (3 * nc) : 0;
  const colorPsnr = nc === 0 ? null : mseC === 0 ? 100 : round(10 * Math.log10((255 * 255) / mseC), 2);
  return {
    psnrDb: psnr,
    mse: round(mse, 3),
    colorPsnrDb: colorPsnr,
    iou: round(uni ? inter / uni : 1, 4),
    refPx: n,
    refOpaquePx: refOpaque,
    fpPx: fp,
    missPx: miss,
  };
}

async function bytesToB64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function b64ToBytes(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

// ---------------------------------------------------------------- vectorize benchmark

interface RunTiming { ms: number; wall: number; pathCount: number; bytes: number; downscaled: boolean }

async function benchLayer(demoId: string, idx: number, preset: VectorPreset, reps: number) {
  const doc = await freshDoc(demoId);
  const layer = doc.layers[idx];
  if (!layer) throw new Error(`no layer ${idx} in ${demoId}`);
  const b = layer.bounds;
  const ref = await layerRef(layer);
  const runs: RunTiming[] = [];
  let last: VectorData | null = null;
  for (let r = 0; r < reps; r++) {
    const t0 = performance.now();
    const v = await vectorizeLayer(layer, preset);
    const wall = performance.now() - t0;
    runs.push({ ms: round(v.ms, 3), wall: round(wall, 3), pathCount: v.pathCount, bytes: v.bytes, downscaled: !!v.params.downscaled });
    last = v;
  }
  if (!last) throw new Error('no run');
  const out = await svgRgba(last.markup, b.w, b.h);
  return {
    demo: demoId,
    layer: layer.name,
    index: idx,
    preset,
    w: b.w,
    h: b.h,
    ...metrics(ref, out),
    pathCount: last.pathCount,
    bytes: last.bytes,
    runs,
    params: last.params,
  };
}

async function coldTrace(demoId: string, idx: number, preset: VectorPreset) {
  const doc = await freshDoc(demoId);
  const layer = doc.layers[idx];
  const t0 = performance.now();
  const v = await vectorizeLayer(layer, preset);
  return { wall: round(performance.now() - t0, 3), ms: round(v.ms, 3), pathCount: v.pathCount, bytes: v.bytes };
}

// ---------------------------------------------------------------- export validation

/** Vectorize the planned layers in a fresh doc and keep it for the export calls that follow. */
const docs = new Map<string, StudioDoc>();

async function prepExportDoc(demoId: string, plan: Record<string, VectorPreset>) {
  const doc = await freshDoc(demoId);
  const summary: { index: number; name: string; preset: VectorPreset; pathCount: number; bytes: number; ms: number; wall: number }[] = [];
  for (const [k, preset] of Object.entries(plan)) {
    const idx = Number(k);
    const layer = doc.layers[idx];
    const t0 = performance.now();
    const v = await vectorizeLayer(layer, preset);
    const wall = performance.now() - t0;
    doc.layers[idx] = { ...layer, mode: 'vector', vector: v };
    summary.push({ index: idx, name: layer.name, preset, pathCount: v.pathCount, bytes: v.bytes, ms: round(v.ms, 3), wall: round(wall, 3) });
  }
  docs.set(demoId, doc);
  return { layers: doc.layers.length, names: doc.layers.map((l) => l.name), vectorized: summary };
}

function count(re: RegExp, s: string): number {
  return (s.match(re) ?? []).length;
}

/** Static Inkscape-style checks on the browser's own parser (independent Python check runs on the files too). */
function inkscapeCheck(svg: string) {
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
  const perr = doc.getElementsByTagName('parsererror').length;
  const root = doc.documentElement;
  const layerGroups = Array.from(root.children).filter((el) => el.tagName === 'g');
  const badGroups = layerGroups.filter(
    (g) => g.getAttribute('inkscape:groupmode') !== 'layer' || !g.getAttribute('inkscape:label'),
  ).length;
  return {
    parseOk: perr === 0,
    rootNs: root.namespaceURI,
    inkscapeNsDeclared: root.getAttribute('xmlns:inkscape') === 'http://www.inkscape.org/namespaces/inkscape',
    topLevelGroups: layerGroups.length,
    groupsMissingLayerAttrs: badGroups,
  };
}

async function svgExports(demoId: string) {
  const doc = docs.get(demoId);
  if (!doc) throw new Error('prepExportDoc first');
  const out = [];
  for (const mode of MODES) {
    const res = await exportSvg(doc, mode);
    const check = validateSvg(res.svg, mode);
    out.push({
      mode,
      svg: res.svg,
      bytes: res.bytes,
      pathCount: res.pathCount,
      imageCount: res.imageCount,
      warnings: res.warnings,
      validateOk: check.ok,
      problems: check.problems,
      imageTags: count(/<image\b/g, res.svg),
      dataUriCount: count(/data:/g, res.svg),
      inkscape: inkscapeCheck(res.svg),
    });
  }
  return out;
}

/** The reference: exportFlattenedPng of the same doc. Returned as base64 PNG (saved by the runner). */
async function flatRef(demoId: string) {
  const doc = docs.get(demoId);
  if (!doc) throw new Error('prepExportDoc first');
  const blob = await exportFlattenedPng(doc);
  return { b64: await bytesToB64(blob), bytes: blob.size, w: doc.width, h: doc.height };
}

/** Reference of the ORIGINAL demo (no vectorization): the loss of the vector layers is measured against this. */
async function flatOriginal(demoId: string) {
  const doc = await freshDoc(demoId);
  const blob = await exportFlattenedPng(doc);
  return { b64: await bytesToB64(blob), bytes: blob.size, w: doc.width, h: doc.height };
}

async function archives(demoId: string) {
  const doc = docs.get(demoId);
  if (!doc) throw new Error('prepExportDoc first');
  const zip = await exportZip(doc);
  const ora = await exportOra(doc);
  const project = await saveProject(doc);
  return {
    zipB64: await bytesToB64(zip),
    zipBytes: zip.size,
    oraB64: await bytesToB64(ora),
    oraBytes: ora.size,
    projectB64: await bytesToB64(project),
    projectBytes: project.size,
  };
}

/** Field-by-field comparison of a saved-then-loaded document (pixels compared decoded, not by file bytes). */
async function roundTrip(demoId: string) {
  const doc = docs.get(demoId);
  if (!doc) throw new Error('prepExportDoc first');
  const project = await saveProject(doc);
  const loaded = await loadProject(project);
  const diffs: string[] = [];
  // Order-insensitive canonical form (sorted keys, undefined dropped) so key order cannot cause false diffs.
  const canon = (x: unknown): unknown => {
    if (Array.isArray(x)) return x.map(canon);
    if (x && typeof x === 'object') {
      const o: Record<string, unknown> = {};
      for (const k of Object.keys(x).sort()) {
        const v = (x as Record<string, unknown>)[k];
        if (v !== undefined) o[k] = canon(v);
      }
      return o;
    }
    return x === undefined ? null : x;
  };
  /** First differing path between two canonical values, or null. */
  const firstDiff = (a: unknown, b: unknown, path: string): string | null => {
    if (typeof a !== typeof b || (a === null) !== (b === null)) return `${path}: ${JSON.stringify(a)} !== ${JSON.stringify(b)}`;
    if (a && typeof a === 'object') {
      const ka = Object.keys(a as object).sort();
      const kb = Object.keys(b as object).sort();
      if (ka.join(',') !== kb.join(',')) return `${path}: keys [${ka}] !== [${kb}]`;
      for (const k of ka) {
        const d = firstDiff((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${path}.${k}`);
        if (d) return d;
      }
      return null;
    }
    return a === b ? null : `${path}: ${JSON.stringify(a)} !== ${JSON.stringify(b)}`;
  };
  const scalar = (label: string, a: unknown, b: unknown) => {
    const d = firstDiff(canon(a), canon(b), label);
    if (d) diffs.push(d.slice(0, 300));
  };
  scalar('doc.name', doc.name, loaded.name);
  scalar('doc.width', doc.width, loaded.width);
  scalar('doc.height', doc.height, loaded.height);
  scalar('doc.id', doc.id, loaded.id);
  scalar('doc.meta', doc.meta, loaded.meta);
  scalar('layer count', doc.layers.length, loaded.layers.length);
  let rasterCompared = 0;
  let vectorCompared = 0;
  for (let i = 0; i < doc.layers.length; i++) {
    const a = doc.layers[i];
    const b = loaded.layers[i];
    if (!b) break;
    const pick = (l: Layer) => ({
      id: l.id, name: l.name, kind: l.kind, visible: l.visible, locked: l.locked, opacity: l.opacity,
      bounds: l.bounds, transform: l.transform, mode: l.mode, tint: l.tint ?? null, text: l.text ?? null,
      provenance: l.provenance ?? null,
    });
    scalar(`layer[${i}] fields`, pick(a), pick(b));
    if (a.vector) {
      vectorCompared++;
      scalar(`layer[${i}] vector`, a.vector, b.vector);
    }
    if (a.raster) {
      if (!b.raster) diffs.push(`layer[${i}] raster missing after load`);
      else {
        const pa = await layerRef(a);
        const pb = await layerRef(b);
        rasterCompared++;
        let same = pa.data.length === pb.data.length;
        for (let k = 0; same && k < pa.data.length; k++) if (pa.data[k] !== pb.data[k]) same = false;
        if (!same) diffs.push(`layer[${i}] raster pixels differ`);
      }
    }
  }
  return { ok: diffs.length === 0, diffs, layers: doc.layers.length, rasterCompared, vectorCompared, projectBytes: project.size };
}

// ---------------------------------------------------------------- reopen checks (run in fresh pages)

/** Reopen an exported SVG via <img> (decoded and drawn at doc size) and compare with the reference PNG. */
async function compareSvgImg(svgUrl: string, refUrl: string, w: number, h: number) {
  const img = await loadImg(svgUrl);
  const c = new OffscreenCanvas(w, h);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('no 2d context');
  ctx.drawImage(img, 0, 0, w, h);
  const out: Rgba = { w, h, data: ctx.getImageData(0, 0, w, h).data };
  const res = await fetch(refUrl);
  const ref = await decodeBlob(await res.blob(), w, h);
  return { naturalW: img.naturalWidth, naturalH: img.naturalHeight, ...metrics(ref, out) };
}

/** Compare a screenshot (PNG, base64) of an SVG opened as a top-level document with the reference PNG. */
async function compareShot(b64: string, refUrl: string, w: number, h: number) {
  const blob = new Blob([b64ToBytes(b64) as BlobPart], { type: 'image/png' });
  const out = await decodeBlob(blob, w, h);
  const ref = await decodeBlob(await (await fetch(refUrl)).blob(), w, h);
  return metrics(ref, out);
}

Object.assign(window, {
  __bench: {
    ready: true,
    demos: async () => (await allDemos()).map((m) => ({
      id: m.id, title: m.title, w: m.width, h: m.height,
      layers: m.layers.map((l, idx) => ({ idx, name: l.name, file: l.file, w: l.w, h: l.h })),
    })),
    presets: async () => PRESETS_LIST,
    benchLayer,
    coldTrace,
    prepExportDoc,
    svgExports,
    flatRef,
    flatOriginal,
    archives,
    roundTrip,
    compareSvgImg,
    compareShot,
  },
});

const PRESETS_LIST = ['logo', 'flat', 'pixel', 'detailed', 'photo'] as VectorPreset[];
