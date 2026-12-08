// Shared image caches for the canvas (owner A3). Decoded images and alpha masks are cached per URL.
import type { Layer, Rect } from '../types';
import type { AlphaMask, ExplodePlane } from './geometry';
import { alphaContentFraction, type ContentFraction } from './contentBox';


export function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

const imagePromises = new Map<string, Promise<HTMLImageElement>>();

export function loadImage(url: string): Promise<HTMLImageElement> {
  const cached = imagePromises.get(url);
  if (cached) return cached;
  const p = new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('image failed to load'));
    img.src = url;
  });
  imagePromises.set(url, p);
  // Failed loads are retried on the next request.
  p.catch(() => imagePromises.delete(url));
  return p;
}

const maskPromises = new Map<string, Promise<AlphaMask>>();
const masks = new Map<string, AlphaMask>();
/** Content box per raster URL (fractions of the raster); null = no opaque content. Set with the mask. */
const contentFracs = new Map<string, ContentFraction | null>();

/** Alpha channel at the raster's natural size; resolves once and is cached. Also derives the content box. */
export function loadAlphaMask(url: string): Promise<AlphaMask> {
  const cached = maskPromises.get(url);
  if (cached) return cached;
  const p = loadImage(url).then((img) => {
    const w = img.naturalWidth;
    const h = img.naturalHeight;
    if (!(w > 0 && h > 0)) throw new Error('image has no pixels');
    const c = makeCanvas(w, h);
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('2D canvas unavailable');
    ctx.drawImage(img, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h).data;
    const alpha = new Uint8Array(w * h);
    for (let i = 0, j = 3; i < alpha.length; i++, j += 4) alpha[i] = data[j];
    const mask: AlphaMask = { width: w, height: h, alpha };
    masks.set(url, mask);
    contentFracs.set(url, alphaContentFraction(alpha, w, h));
    return mask;
  });
  maskPromises.set(url, p);
  p.catch(() => maskPromises.delete(url));
  return p;
}

/** Synchronous lookup; undefined until loadAlphaMask(url) has resolved. */
export function peekAlphaMask(url: string): AlphaMask | undefined {
  return masks.get(url);
}

/**
 * Content box of a raster URL as fractions of the raster: undefined until its mask has loaded,
 * null when the raster has no opaque content. The raster is drawn stretched over the layer bounds,
 * so a fraction maps to the same fraction of bounds.
 */
export function peekContentFraction(url: string): ContentFraction | null | undefined {
  return contentFracs.get(url);
}

/**
 * The plane a layer contributes to the exploded view: its bounds and transform, plus the content
 * rect (absolute doc px at identity) once the raster's alpha is known. Vector and text layers, and
 * rasters still loading, use their bounds.
 */
export function planeOf(l: Pick<Layer, 'name' | 'bounds' | 'transform' | 'raster'>): ExplodePlane {
  const url = l.raster?.url;
  const fr = url ? peekContentFraction(url) : undefined;
  let content: Rect | undefined;
  if (fr) {
    const b = l.bounds;
    content = { x: b.x + fr.x0 * b.w, y: b.y + fr.y0 * b.h, w: (fr.x1 - fr.x0) * b.w, h: (fr.y1 - fr.y0) * b.h };
  }
  return { name: l.name, bounds: l.bounds, transform: l.transform, content };
}

