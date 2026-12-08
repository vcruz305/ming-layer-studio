// Shared document compositor (owner A3). Used by the flattened PNG export (A5) and tinting.
// Correctness over speed: each layer is drawn with the same transform the workspace uses.
import type { Layer, StudioDoc } from '../types';
import { loadImage, makeCanvas } from './images';

export interface RenderOpts {
  scale?: number;
  only?: string[];
  background?: string | null;
}

/** '#rgb' or '#rrggbb' (leading # optional) → [r, g, b], else null. */
export function parseHexColor(color: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim());
  if (!m) return null;
  let h = m[1];
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

/** Multiply-style recolour in place: rgb ← rgb × tint / 255. Alpha is untouched. */
export function multiplyTintPixels(data: Uint8ClampedArray, rgb: [number, number, number]): void {
  const [tr, tg, tb] = rgb;
  for (let i = 0; i < data.length; i += 4) {
    data[i] = Math.round((data[i] * tr) / 255);
    data[i + 1] = Math.round((data[i + 1] * tg) / 255);
    data[i + 2] = Math.round((data[i + 2] * tb) / 255);
  }
}

/** Returns a new w×h canvas with `src` multiplied by `color`, alpha preserved. Invalid colour → untinted. */
export async function applyTint(src: CanvasImageSource, w: number, h: number, color: string): Promise<HTMLCanvasElement> {
  const canvas = makeCanvas(w, h);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('2D canvas unavailable');
  ctx.drawImage(src, 0, 0, canvas.width, canvas.height);
  const rgb = parseHexColor(color);
  if (!rgb) return canvas;
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  multiplyTintPixels(img.data, rgb);
  ctx.putImageData(img, 0, 0);
  return canvas;
}

const tintUrls = new Map<string, Promise<string>>();

/** Object URL of a tinted raster, cached per (url, colour). Used by the workspace. */
export function tintedObjectUrl(url: string, w: number, h: number, color: string): Promise<string> {
  const key = `${url}|${color.toLowerCase()}|${w}x${h}`;
  const cached = tintUrls.get(key);
  if (cached) return cached;
  const p = loadImage(url)
    .then((img) => applyTint(img, w, h, color))
    .then(
      (canvas) =>
        new Promise<string>((resolve, reject) => {
          canvas.toBlob((blob) => {
            if (blob) resolve(URL.createObjectURL(blob));
            else reject(new Error('tint encode failed'));
          }, 'image/png');
        }),
    );
  tintUrls.set(key, p);
  p.catch(() => tintUrls.delete(key));
  return p;
}

function loadSvgImage(svg: string): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('vector layer failed to load'));
    };
    img.src = url;
  });
}

type Ctx2D = CanvasRenderingContext2D & { letterSpacing?: string };

async function drawRaster(ctx: CanvasRenderingContext2D, layer: Layer): Promise<void> {
  const raster = layer.raster;
  if (!raster) return;
  const src = await loadImage(raster.url);
  const b = layer.bounds;
  const tinted = layer.tint ? await applyTint(src, raster.width, raster.height, layer.tint) : src;
  ctx.drawImage(tinted, b.x, b.y, b.w, b.h);
}

async function drawVector(ctx: CanvasRenderingContext2D, layer: Layer, scale: number): Promise<void> {
  const v = layer.vector;
  if (!v) return;
  const b = layer.bounds;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${b.w * scale}" height="${b.h * scale}" viewBox="0 0 ${b.w} ${b.h}">${v.markup}</svg>`;
  const img = await loadSvgImage(svg);
  ctx.drawImage(img, b.x, b.y, b.w, b.h);
}

function drawText(ctx: CanvasRenderingContext2D, layer: Layer): void {
  const t = layer.text;
  if (!t) return;
  const b = layer.bounds;
  const c = ctx as Ctx2D;
  c.font = `${t.fontWeight} ${t.fontSize}px ${t.fontFamily}`;
  c.fillStyle = t.color;
  c.textBaseline = 'alphabetic';
  c.textAlign = 'left';
  if ('letterSpacing' in c) c.letterSpacing = `${t.letterSpacing}px`;
  // Match the DOM text in the workspace (line-height 1.2): the content area is centred in each line
  // box, so the baseline sits at half-leading + the font's own ascent.
  const lineH = t.fontSize * 1.2;
  const metrics = c.measureText('Mg');
  const ascent = metrics.fontBoundingBoxAscent ?? t.fontSize * 0.8;
  const descent = metrics.fontBoundingBoxDescent ?? t.fontSize * 0.2;
  const halfLeading = (lineH - (ascent + descent)) / 2;
  t.text.split('\n').forEach((line, i) => {
    const width = c.measureText(line).width;
    const x = t.align === 'center' ? b.x + (b.w - width) / 2 : t.align === 'right' ? b.x + b.w - width : b.x;
    c.fillText(line, x, b.y + i * lineH + halfLeading + ascent);
  });
}

async function drawLayer(ctx: CanvasRenderingContext2D, layer: Layer, scale: number): Promise<void> {
  const b = layer.bounds;
  const t = layer.transform;
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;
  ctx.save();
  try {
    ctx.globalAlpha = Math.min(1, Math.max(0, layer.opacity));
    ctx.translate(cx + t.x, cy + t.y);
    ctx.rotate((t.rotation * Math.PI) / 180);
    ctx.scale(t.scaleX, t.scaleY);
    ctx.translate(-cx, -cy);
    if (layer.mode === 'text' && layer.text) drawText(ctx, layer);
    else if (layer.mode === 'vector' && layer.vector) await drawVector(ctx, layer, scale);
    else await drawRaster(ctx, layer);
  } finally {
    ctx.restore();
  }
}

/**
 * Draw the visible layers back-to-front at `scale`. Layers hidden in the doc are skipped; `only`
 * restricts to the given ids. Vector layers are drawn from their markup; text layers via fillText.
 */
export async function renderDocToCanvas(doc: StudioDoc, opts: RenderOpts = {}): Promise<HTMLCanvasElement> {
  const scale = opts.scale && opts.scale > 0 ? opts.scale : 1;
  const canvas = makeCanvas(doc.width * scale, doc.height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  if (opts.background) {
    ctx.fillStyle = opts.background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  for (const layer of doc.layers) {
    if (!layer.visible) continue;
    if (opts.only && !opts.only.includes(layer.id)) continue;
    await drawLayer(ctx, layer, scale);
  }
  return canvas;
}
