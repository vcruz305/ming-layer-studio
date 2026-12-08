// SVG export (owner A4): layered-raster, hybrid and full-vector modes, plus a validator.
//
// Structure: <svg> root with xmlns/xmlns:xlink/xmlns:inkscape, width/height and viewBox = doc px.
// One <g id="layer-<id>" inkscape:groupmode="layer" inkscape:label opacity transform> per emitted
// layer, BACK-to-FRONT (document order = paint order). The layer transform is the editor's own
// affine (canvas/geometry.ts layerAffine), so SVG and workspace agree.
//
// Tint: raster layers are multiplied into their PNG pixels (alpha kept), so the image itself is
// recoloured. Vector paths get their explicit fill attributes replaced by the tint (fill="none"
// is kept) and the layer group carries fill=tint for implicit fills. Text uses the tint as fill.
import type { Layer, RasterData, StudioDoc, SvgExportMode, SvgExportResult, TextData, VectorData } from '../types';
import { layerAffine } from '../canvas/geometry';
import { escapeAttr, escapeText, prefixIds, sanitizeSvgMarkup } from './sanitize';
import { vectorizeLayer } from '../vectorization';

const SVG_NS = 'http://www.w3.org/2000/svg';
const XLINK_NS = 'http://www.w3.org/1999/xlink';
const INKSCAPE_NS = 'http://www.inkscape.org/namespaces/inkscape';
/** Layers that are not vector/text in full-vector mode are traced with this preset. */
const VECTOR_FALLBACK_PRESET = 'detailed';
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
const CSS_COLOR = /^(#[0-9a-fA-F]{3,8}|[a-zA-Z]{3,20})$/;

const DESC: Record<SvgExportMode, string> = {
  raster: 'Raster-based SVG export: every layer is an embedded PNG (data URI). Not editable as vector paths.',
  hybrid: 'Hybrid SVG export: vector layers are traced paths, text layers are editable <text>, other layers are embedded PNG.',
  vector: 'Full-vector SVG export: traced paths and editable text only, no embedded raster data.',
};

interface Body {
  markup: string;
  paths: number;
  images: number;
  /** Extra attribute text put on the layer group (e.g. fill for tint). */
  groupAttrs?: string;
}

const ALLOWED_TAGS = new Set([
  'svg', 'g', 'path', 'polygon', 'polyline', 'rect', 'circle', 'ellipse', 'line', 'text', 'tspan',
  'defs', 'clipPath', 'mask', 'linearGradient', 'radialGradient', 'stop', 'title', 'desc', 'image',
]);

// ---------------------------------------------------------------- small helpers

function num(n: number): string {
  if (!Number.isFinite(n)) return '0';
  return String(Math.round(n * 1e9) / 1e9);
}

function bytesToBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(s);
}

function utf8Len(s: string): number {
  return new TextEncoder().encode(s).length;
}

function safeLayerId(id: string, used: Set<string>): string {
  let base = 'layer-' + String(id).toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
  if (base === 'layer-') base = 'layer-x';
  let candidate = base;
  let n = 2;
  while (used.has(candidate)) candidate = `${base}-${n++}`;
  used.add(candidate);
  return candidate;
}

/** Layer-local transform as an SVG matrix() attribute, or '' for identity. */
export function layerTransformAttr(layer: Layer): string {
  const t = layer.transform;
  if (t.x === 0 && t.y === 0 && t.scaleX === 1 && t.scaleY === 1 && t.rotation === 0) return '';
  const [a, b, c, d, e, f] = layerAffine(layer.bounds, t);
  return ` transform="matrix(${num(a)} ${num(b)} ${num(c)} ${num(d)} ${num(e)} ${num(f)})"`;
}

function validColor(c: string | null | undefined): string | null {
  return c && CSS_COLOR.test(c.trim()) ? c.trim() : null;
}

function tintOf(layer: Layer): string | null {
  const t = layer.tint ?? null;
  return t && HEX_COLOR.test(t) ? t : null;
}

async function fetchBytes(r: RasterData): Promise<Uint8Array> {
  if (r.blob) return new Uint8Array(await r.blob.arrayBuffer());
  const res = await fetch(r.url);
  if (!res.ok) throw new Error(`raster fetch failed: HTTP ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

/** Multiply `bytes` (PNG) by the tint colour, alpha preserved. Null if canvas APIs are missing. */
async function tintPng(bytes: Uint8Array, color: string): Promise<Uint8Array | null> {
  if (typeof createImageBitmap !== 'function' || typeof OffscreenCanvas === 'undefined') return null;
  const bitmap = await createImageBitmap(new Blob([bytes as BlobPart], { type: 'image/png' }));
  try {
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(bitmap, 0, 0);
    const img = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
    const tr = parseInt(color.slice(1, 3), 16);
    const tg = parseInt(color.slice(3, 5), 16);
    const tb = parseInt(color.slice(5, 7), 16);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      d[i] = (d[i] * tr) / 255;
      d[i + 1] = (d[i + 1] * tg) / 255;
      d[i + 2] = (d[i + 2] * tb) / 255;
    }
    ctx.putImageData(img, 0, 0);
    const blob = await canvas.convertToBlob({ type: 'image/png' });
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    bitmap.close();
  }
}

/** Text layer without a stored raster: draw it the way the workspace does (top-aligned lines). */
async function rasterizeText(layer: Layer): Promise<Uint8Array | null> {
  const t = layer.text;
  if (!t || typeof OffscreenCanvas === 'undefined') return null;
  const b = layer.bounds;
  const canvas = new OffscreenCanvas(Math.max(1, Math.ceil(b.w)), Math.max(1, Math.ceil(b.h)));
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.font = `${t.fontWeight} ${t.fontSize}px ${t.fontFamily}`;
  ctx.fillStyle = t.color;
  ctx.textBaseline = 'top';
  const lineH = t.fontSize * 1.2;
  t.text.split('\n').forEach((line, i) => {
    const width = ctx.measureText(line).width;
    const x = t.align === 'center' ? (b.w - width) / 2 : t.align === 'right' ? b.w - width : 0;
    ctx.fillText(line, x, i * lineH);
  });
  const blob = await canvas.convertToBlob({ type: 'image/png' });
  return new Uint8Array(await blob.arrayBuffer());
}

// ---------------------------------------------------------------- body builders

function imageBody(layer: Layer, png: Uint8Array): Body {
  const b = layer.bounds;
  const href = `data:image/png;base64,${bytesToBase64(png)}`;
  return {
    markup: `<image x="${num(b.x)}" y="${num(b.y)}" width="${num(b.w)}" height="${num(b.h)}" preserveAspectRatio="none" href="${href}"/>`,
    paths: 0,
    images: 1,
  };
}

function vectorBody(layer: Layer, v: VectorData, prefix: string, tint: string | null): Body {
  const cleaned = sanitizeSvgMarkup(v.markup)
    .replace(/^\s*<svg\b[^>]*>/, '')
    .replace(/<\/svg>\s*$/, '');
  let markup = prefixIds(cleaned, prefix);
  if (tint) {
    markup = markup.replace(/\sfill="(?!none")[^"]*"/g, ` fill="${tint}"`);
  }
  const b = layer.bounds;
  return {
    markup: `<g transform="translate(${num(b.x)} ${num(b.y)})">${markup}</g>`,
    paths: (markup.match(/<path\b/g) ?? []).length,
    images: 0,
    groupAttrs: tint ? ` fill="${tint}"` : '',
  };
}

function textBody(layer: Layer, t: TextData, tint: string | null): Body {
  const b = layer.bounds;
  const lineH = t.fontSize * 1.2;
  const anchor = t.align === 'center' ? 'middle' : t.align === 'right' ? 'end' : 'start';
  const x = t.align === 'center' ? b.x + b.w / 2 : t.align === 'right' ? b.x + b.w : b.x;
  const fill = tint ?? validColor(t.color) ?? '#000000';
  const lines = t.text.split('\n').map((line, i) =>
    `<tspan x="${num(x)}" y="${num(b.y + i * lineH)}">${escapeText(line)}</tspan>`,
  );
  const markup =
    `<text font-family="${escapeAttr(t.fontFamily)}" font-size="${num(t.fontSize)}" font-weight="${num(t.fontWeight)}"` +
    ` letter-spacing="${num(t.letterSpacing)}" text-anchor="${anchor}" dominant-baseline="hanging" fill="${escapeAttr(fill)}">` +
    lines.join('') +
    '</text>';
  return { markup, paths: 0, images: 0 };
}

// ---------------------------------------------------------------- per-layer dispatch

interface Ctx {
  mode: SvgExportMode;
  warnings: string[];
  index: number;
  tracer: (layer: Layer) => Promise<VectorData>;
}

async function pngFor(layer: Layer, ctx: Ctx): Promise<Uint8Array | null> {
  const r = layer.raster;
  if (!r) return null;
  let bytes = await fetchBytes(r);
  const tint = tintOf(layer);
  if (tint) {
    const tinted = await tintPng(bytes, tint).catch(() => null);
    if (tinted) bytes = tinted;
    else ctx.warnings.push(`layer "${layer.name}": tint not applied (canvas unavailable)`);
  }
  return bytes;
}

function isText(layer: Layer): layer is Layer & { text: TextData } {
  return layer.mode === 'text' && !!layer.text;
}

function isVector(layer: Layer): layer is Layer & { vector: VectorData } {
  return layer.mode === 'vector' && !!layer.vector;
}

async function rasterBody(layer: Layer, ctx: Ctx): Promise<Body | null> {
  let png = await pngFor(layer, ctx);
  if (!png && isText(layer)) {
    png = await rasterizeText(layer).catch(() => null);
  }
  if (!png) {
    ctx.warnings.push(`layer "${layer.name}": no raster data, layer omitted`);
    return null;
  }
  return imageBody(layer, png);
}

async function bodyFor(layer: Layer, ctx: Ctx, prefix: string): Promise<Body | null> {
  const tint = tintOf(layer);
  switch (ctx.mode) {
    case 'raster':
      return rasterBody(layer, ctx);

    case 'hybrid': {
      if (isVector(layer)) return vectorBody(layer, layer.vector, prefix, tint);
      if (isText(layer)) return textBody(layer, layer.text, tint);
      if (layer.mode === 'vector') ctx.warnings.push(`layer "${layer.name}": no vector data, embedded as PNG`);
      return rasterBody(layer, ctx);
    }

    case 'vector': {
      if (isText(layer)) return textBody(layer, layer.text, tint);
      if (isVector(layer)) return vectorBody(layer, layer.vector, prefix, tint);
      try {
        const v = await ctx.tracer(layer);
        return vectorBody(layer, v, prefix, tint);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        ctx.warnings.push(`layer "${layer.name}": trace failed (${msg}), layer omitted from vector export`);
        return null;
      }
    }
  }
}

// ---------------------------------------------------------------- export

export interface ExportSvgOptions {
  /** Emit hidden layers too, with display="none". Default false. */
  includeHidden?: boolean;
}

/**
 * Build a self-contained SVG for the document.
 * - raster: every emitted layer is an embedded PNG.
 * - hybrid: mode 'vector' layers with vector data → paths; mode 'text' → <text>; the rest → PNG.
 * - vector: every emitted layer is paths or text. Raster-only layers are traced ('detailed' preset);
 *   a layer that cannot be traced is omitted with a warning. No <image>, no data: URIs.
 */
export async function exportSvg(
  doc: StudioDoc,
  mode: SvgExportMode,
  opts: ExportSvgOptions = {},
): Promise<SvgExportResult> {
  const warnings: string[] = [];
  const usedIds = new Set<string>();
  const ctx: Ctx = { mode, warnings, index: 0, tracer: (layer) => vectorizeLayer(layer, VECTOR_FALLBACK_PRESET) };
  const groups: string[] = [];
  let pathCount = 0;
  let imageCount = 0;

  const W = num(doc.width);
  const H = num(doc.height);

  for (let i = 0; i < doc.layers.length; i++) {
    const layer = doc.layers[i];
    if (!layer.visible && !opts.includeHidden) continue;
    ctx.index = i;
    const prefix = `v${i}-`;
    const body = await bodyFor(layer, ctx, prefix);
    if (!body) continue;
    pathCount += body.paths;
    imageCount += body.images;

    const attrs: string[] = [
      ` id="${safeLayerId(layer.id, usedIds)}"`,
      ' inkscape:groupmode="layer"',
      ` inkscape:label="${escapeAttr(layer.name)}"`,
    ];
    if (layer.opacity !== 1) attrs.push(` opacity="${num(layer.opacity)}"`);
    attrs.push(layerTransformAttr(layer));
    if (!layer.visible) attrs.push(' display="none"');
    if (body.groupAttrs) attrs.push(body.groupAttrs);
    groups.push(`<g${attrs.join('')}>${body.markup}</g>`);
  }

  const svg =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<svg xmlns="${SVG_NS}" xmlns:xlink="${XLINK_NS}" xmlns:inkscape="${INKSCAPE_NS}"` +
    ` width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">\n` +
    `<desc>${escapeText(DESC[mode])}</desc>\n` +
    groups.map((g) => g + '\n').join('') +
    `</svg>\n`;

  return { svg, bytes: utf8Len(svg), pathCount, imageCount, warnings };
}

// ---------------------------------------------------------------- validation

/** Well-formedness via DOMParser when available. Returns null when there is no DOM parser. */
function parseXml(svg: string): 'ok' | 'error' | null {
  if (typeof DOMParser === 'undefined') return null;
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
  return doc.getElementsByTagName('parsererror').length > 0 ? 'error' : 'ok';
}

/** Fallback for environments without DOMParser: tag balance on a simple tokenizer. */
function tagsBalanced(svg: string): boolean {
  const stack: string[] = [];
  const re = /<(\/?)([A-Za-z][\w:.-]*)[^>]*?(\/?)>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(svg)) !== null) {
    const [, close, name, selfClose] = m;
    if (selfClose) continue;
    if (close) {
      if (stack.pop() !== name) return false;
    } else {
      stack.push(name);
    }
  }
  return stack.length === 0;
}

/**
 * Checks an exported (or any) SVG string. All modes: well-formed, no script/foreignObject/DOCTYPE,
 * no on* attributes, no javascript:/vbscript:, no @import, no external url() or href/src.
 * Only allow-listed elements. Raster/hybrid: images must be data:image/png;base64.
 * Vector: no <image> and no data: payloads at all.
 */
export function validateSvg(svg: string, mode: SvgExportMode): { ok: boolean; problems: string[] } {
  const problems: string[] = [];
  const parsed = parseXml(svg);
  if (parsed === 'error') problems.push('not well-formed XML');
  else if (parsed === null && !tagsBalanced(svg)) problems.push('not well-formed XML (tag balance)');

  const rules: [RegExp, string][] = [
    [/<\s*script\b/i, 'contains <script>'],
    [/<\s*foreignObject\b/i, 'contains <foreignObject>'],
    [/<!\s*(DOCTYPE|ENTITY)/i, 'contains DOCTYPE or ENTITY declaration'],
    [/\son[a-z]+\s*=/i, 'contains an on* event attribute'],
    [/javascript\s*:|vbscript\s*:/i, 'contains a javascript: or vbscript: URL'],
    [/@import/i, 'contains @import'],
    [/expression\s*\(/i, 'contains expression()'],
    [/url\(\s*['"]?(?!#)/i, 'contains an external url() reference'],
    [/\b(?:href|src)\s*=\s*["'](?!#|data:image\/png;base64,)/i, 'contains an external href/src reference'],
  ];
  for (const [re, msg] of rules) if (re.test(svg)) problems.push(msg);

  // Element allow-list: a tag scan (works without DOMParser too).
  const badTags = new Set<string>();
  for (const m of svg.matchAll(/<\/?([A-Za-z][\w:.-]*)/g)) {
    if (!ALLOWED_TAGS.has(m[1])) badTags.add(m[1]);
  }
  for (const t of badTags) problems.push(`element <${t}> is not allowed`);

  if (mode === 'vector') {
    if (/<image\b/i.test(svg)) problems.push('contains <image> in vector export');
    if (/data:/i.test(svg)) problems.push('contains a data: payload in vector export');
  } else {
    const uris = svg.match(/data:[^"'\s)]*/gi) ?? [];
    for (const u of uris) {
      if (!/^data:image\/png;base64,/i.test(u)) {
        problems.push('contains a data: URI that is not a PNG');
        break;
      }
    }
  }
  return { ok: problems.length === 0, problems };
}
