// Shared image caches for the canvas (owner A3). Decoded images and alpha masks are cached per URL.
import type { AlphaMask } from './geometry';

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

/** Alpha channel at the raster's natural size; resolves once and is cached. */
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
