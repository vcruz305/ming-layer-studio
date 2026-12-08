// Content-rect rules for exploded cards (owner A3). The placeholder case matters: a Ming layer
// can come back nearly transparent (faint residue only), and its card must collapse to a small
// placeholder at the layer's position instead of a full-canvas empty outline.
import { describe, expect, it } from 'vitest';
import { IDENTITY, type Rect } from '../types';
import {
  contentRectFor, EMPTY_PLACEHOLDER_FRACTION, EMPTY_PLACEHOLDER_MAX_PX, EMPTY_PLACEHOLDER_MIN_PX, planeOf,
} from './images';

const bounds: Rect = { x: 100, y: 50, w: 800, h: 400 };

describe('contentRectFor', () => {
  it('maps a content fraction onto the layer bounds', () => {
    expect(contentRectFor(bounds, { x0: 0.25, y0: 0.5, x1: 0.75, y1: 1 })).toEqual({ x: 300, y: 250, w: 400, h: 200 });
  });

  it('collapses a contentless raster to a small card at the layer position, never a full-canvas outline', () => {
    const r = contentRectFor(bounds, null)!;
    // Centred on the layer's bounds.
    expect(r.x + r.w / 2).toBeCloseTo(bounds.x + bounds.w / 2, 6);
    expect(r.y + r.h / 2).toBeCloseTo(bounds.y + bounds.h / 2, 6);
    // Square and small: a fraction of the smaller bounds side (400 * 0.08 = 32, within the clamp).
    expect(r.w).toBe(r.h);
    expect(r.w).toBeCloseTo(Math.min(bounds.h * EMPTY_PLACEHOLDER_FRACTION, EMPTY_PLACEHOLDER_MAX_PX), 6);
    expect(r.w).toBeGreaterThan(0);
    expect(r.w).toBeLessThan(Math.min(bounds.w, bounds.h) * 0.2);
  });

  it('clamps the placeholder side for tiny and huge layers', () => {
    expect(contentRectFor({ x: 0, y: 0, w: 40, h: 40 }, null)!.w).toBe(EMPTY_PLACEHOLDER_MIN_PX);
    expect(contentRectFor({ x: 0, y: 0, w: 4000, h: 4000 }, null)!.w).toBe(EMPTY_PLACEHOLDER_MAX_PX);
  });

  it('returns undefined while the mask is still loading (the bounds are used then)', () => {
    expect(contentRectFor(bounds, undefined)).toBeUndefined();
  });
});

describe('planeOf', () => {
  it('uses bounds for rasters whose mask has not loaded, and for vector/text layers', () => {
    const raster = planeOf({
      name: 'a', bounds, transform: { ...IDENTITY },
      raster: { url: 'blob:not-loaded', width: 10, height: 10 },
    });
    expect(raster.name).toBe('a');
    expect(raster.bounds).toBe(bounds);
    expect(raster.transform).toEqual(IDENTITY);
    expect(raster.content).toBeUndefined();

    const text = planeOf({ name: 't', bounds, transform: { ...IDENTITY } });
    expect(text.content).toBeUndefined();
  });
});
