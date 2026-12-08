import { describe, expect, it } from 'vitest';
import { alphaContentFraction, CONTENT_ALPHA, CONTENT_FULL_COVER } from './contentBox';

/** Row-major alpha grid filled with `fill`, then `paint` applied per pixel. */
function grid(w: number, h: number, fill: number, paint?: (x: number, y: number) => number | undefined): Uint8Array {
  const a = new Uint8Array(w * h).fill(fill);
  if (paint) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = paint(x, y);
    if (v !== undefined) a[y * w + x] = v;
  }
  return a;
}

const inRect = (x0: number, y0: number, x1: number, y1: number, v = 255) => (x: number, y: number) =>
  x >= x0 && x < x1 && y >= y0 && y < y1 ? v : undefined;

describe('alphaContentFraction', () => {
  it('finds the box of an opaque object on a transparent canvas (exact on a 1:1 grid)', () => {
    const w = 100;
    const h = 80;
    const f = alphaContentFraction(grid(w, h, 0, inRect(20, 10, 60, 50)), w, h)!;
    expect(f.x0).toBeCloseTo(0.2, 9);
    expect(f.y0).toBeCloseTo(0.125, 9);
    expect(f.x1).toBeCloseTo(0.6, 9);
    expect(f.y1).toBeCloseTo(0.625, 9);
  });

  it('ignores low-level alpha residue across the whole canvas (below the threshold)', () => {
    const w = 300;
    const h = 200;
    // Residue at alpha 31 everywhere: no content at all.
    expect(alphaContentFraction(grid(w, h, CONTENT_ALPHA - 1), w, h)).toBeNull();
    // Residue plus a real object: the box is the object, not the whole canvas.
    const a = grid(w, h, CONTENT_ALPHA - 1, inRect(100, 60, 160, 120));
    const f = alphaContentFraction(a, w, h)!;
    expect(f.x0).toBeGreaterThan(0.3);
    expect(f.x1).toBeLessThan(0.6);
    expect(f.y0).toBeGreaterThan(0.25);
    expect(f.y1).toBeLessThan(0.65);
  });

  it('treats alpha at the threshold as content', () => {
    const w = 60;
    const h = 60;
    expect(alphaContentFraction(grid(w, h, 0, inRect(10, 10, 30, 30, CONTENT_ALPHA)), w, h)).not.toBeNull();
    expect(alphaContentFraction(grid(w, h, 0, inRect(10, 10, 30, 30, CONTENT_ALPHA - 1)), w, h)).toBeNull();
  });

  it('drops isolated specks far from the object', () => {
    const w = 384; // grid cell 2 px: a single opaque pixel is a weak, isolated cell
    const h = 384;
    const speck = (x: number, y: number) => (x === 370 && y === 370 ? 255 : undefined);
    const obj = inRect(100, 100, 140, 140);
    const f = alphaContentFraction(grid(w, h, 0, (x, y) => obj(x, y) ?? speck(x, y)), w, h)!;
    expect(f.x1 * w).toBeLessThanOrEqual(141);
    expect(f.y1 * h).toBeLessThanOrEqual(141);
  });

  it('keeps a substantial separate blob, even when it is not next to the main object', () => {
    const w = 384;
    const h = 384;
    const f = alphaContentFraction(grid(w, h, 0, (x, y) => inRect(20, 20, 60, 60)(x, y) ?? inRect(300, 300, 340, 340)(x, y)), w, h)!;
    expect(f.x1 * w).toBeGreaterThanOrEqual(339);
  });

  it('returns the full raster when the box covers most of the canvas', () => {
    const w = 100;
    const h = 100;
    const cover = Math.sqrt(CONTENT_FULL_COVER) * 100 + 2;
    expect(alphaContentFraction(grid(w, h, 0, inRect(0, 0, cover, cover)), w, h)).toEqual({ x0: 0, y0: 0, x1: 1, y1: 1 });
    expect(alphaContentFraction(grid(w, h, 255), w, h)).toEqual({ x0: 0, y0: 0, x1: 1, y1: 1 });
  });

  it('is null for an empty or malformed grid', () => {
    expect(alphaContentFraction(new Uint8Array(0), 0, 0)).toBeNull();
    expect(alphaContentFraction(new Uint8Array(3), 4, 4)).toBeNull();
    expect(alphaContentFraction(grid(10, 10, 0), 10, 10)).toBeNull();
  });
});
