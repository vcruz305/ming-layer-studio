import { describe, expect, it } from 'vitest';
import type { Layer, Rect, Transform } from '../types';
import { IDENTITY } from '../types';
import {
  applyAffine, ALPHA_THRESHOLD, centerOf, CORNER_SIGN, gizmoOf, hitLayer, invertAffine,
  layerAffine, layerCss, layerCorners, oppositeCornerWorld, oppositeFrameCornerWorld, pickLayer,
  rotateTransform, scaleFromCorner, moveTransform, toLocal, type AlphaMask,
} from './geometry';

const close = (a: number, b: number, eps = 1e-7) => expect(Math.abs(a - b)).toBeLessThan(eps);
const B: Rect = { x: 100, y: 50, w: 200, h: 100 };
const T = (over: Partial<Transform> = {}): Transform => ({ ...IDENTITY, ...over });

function layer(over: Partial<Layer> = {}): Layer {
  return {
    id: 'a', name: 'a', kind: 'upload', visible: true, locked: false, opacity: 1,
    bounds: B, transform: T(), mode: 'raster', raster: { url: 'u', width: 200, height: 100 }, ...over,
  };
}

describe('layer affine', () => {
  it('identity leaves points alone', () => {
    const m = layerAffine(B, IDENTITY);
    const p = applyAffine(m, { x: 7, y: -3 });
    close(p.x, 7);
    close(p.y, -3);
  });

  it('matches the CSS chain translate() rotate() scale() about the bounds centre', () => {
    // Reference: rotate a point about the centre by hand with the same order (scale, rotate, translate).
    const t = T({ x: 12, y: -8, scaleX: 1.5, scaleY: 0.5, rotation: 30 });
    const m = layerAffine(B, t);
    const c = centerOf(B);
    const p = { x: 180, y: 120 };
    const q = { x: (p.x - c.x) * 1.5, y: (p.y - c.y) * 0.5 };
    const rad = (30 * Math.PI) / 180;
    const r = { x: Math.cos(rad) * q.x - Math.sin(rad) * q.y, y: Math.sin(rad) * q.x + Math.cos(rad) * q.y };
    const want = { x: c.x + 12 + r.x, y: c.y - 8 + r.y };
    const got = applyAffine(m, p);
    close(got.x, want.x);
    close(got.y, want.y);
    expect(layerCss(t)).toBe('translate(12px, -8px) rotate(30deg) scale(1.5, 0.5)');
  });

  it('inverse undoes the forward map', () => {
    const t = T({ x: -33, y: 21, scaleX: 2.2, scaleY: 0.7, rotation: -117 });
    const m = layerAffine(B, t);
    const inv = invertAffine(m)!;
    for (const p of [{ x: 0, y: 0 }, { x: 250, y: 90 }, { x: -40, y: 1000 }]) {
      const back = applyAffine(inv, applyAffine(m, p));
      close(back.x, p.x, 1e-6);
      close(back.y, p.y, 1e-6);
    }
  });

  it('a zero scale is not invertible', () => {
    expect(invertAffine(layerAffine(B, T({ scaleX: 0 })))).toBeNull();
    expect(toLocal(B, T({ scaleX: 0 }), { x: 1, y: 1 })).toBeNull();
  });

  it('corners follow the transform', () => {
    const corners = layerCorners(B, T({ x: 10, y: 0 }));
    close(corners[0].x, 110);
    close(corners[2].x, 310);
    close(corners[2].y, 150);
  });
});

describe('gizmo and anchored scaling', () => {
  it('scaling from a corner keeps the opposite corner fixed and puts the dragged corner under the pointer', () => {
    const t0 = T({ rotation: 25, x: 5, y: -4 });
    for (const corner of ['nw', 'ne', 'se', 'sw'] as const) {
      const anchor = oppositeCornerWorld(B, t0, corner);
      const c = centerOf(B);
      const s = CORNER_SIGN[corner];
      // Pointer position that *should* be the dragged corner under the same (identity-scale) transform:
      const pointer = { x: anchor.x + s.x * 40, y: anchor.y + s.y * 25 };
      const t1 = scaleFromCorner({ bounds: B, t0, corner, anchor, pointer, keepRatio: false });
      expect(t1.scaleX).toBeGreaterThan(0);
      expect(t1.scaleY).toBeGreaterThan(0);
      // Anchor stays put.
      const aNow = oppositeCornerWorld(B, t1, corner);
      close(aNow.x, anchor.x, 1e-6);
      close(aNow.y, anchor.y, 1e-6);
      // Dragged corner lands on the pointer (exact in the rotated frame).
      const movedCorner = applyAffine(layerAffine(B, t1), { x: c.x + s.x * B.w / 2, y: c.y + s.y * B.h / 2 });
      close(movedCorner.x, pointer.x, 1e-6);
      close(movedCorner.y, pointer.y, 1e-6);
    }
  });

  it('keep-ratio uses one factor on both axes', () => {
    const t0 = T();
    const anchor = oppositeCornerWorld(B, t0, 'se');
    const t1 = scaleFromCorner({ bounds: B, t0, corner: 'se', anchor, pointer: { x: anchor.x + 400, y: anchor.y + 50 }, keepRatio: true });
    close(t1.scaleX / t0.scaleX, t1.scaleY / t0.scaleY);
  });

  it('never flips below the minimum scale', () => {
    const t0 = T();
    const anchor = oppositeCornerWorld(B, t0, 'nw');
    const t1 = scaleFromCorner({ bounds: B, t0, corner: 'nw', anchor, pointer: { x: anchor.x + 500, y: anchor.y + 500 }, keepRatio: false });
    expect(t1.scaleX).toBeGreaterThan(0);
    expect(t1.scaleY).toBeGreaterThan(0);
  });

  it('gizmo handles sit at the transformed corners and a rotate handle above top-centre', () => {
    const g = gizmoOf(B, T(), 2);
    expect(g.corners.map((c) => c.name)).toEqual(['nw', 'ne', 'se', 'sw']);
    close(g.corners[0].p.x, 100);
    close(g.corners[2].p.y, 150);
    close(g.rotate.x, 200);
    close(g.rotate.y, 50 - 28 / 2);
  });

  it('gizmo with a frame hugs the frame corners, not the bounds corners', () => {
    const frame: Rect = { x: 130, y: 70, w: 140, h: 60 };
    const g = gizmoOf(B, T(), 1, frame);
    // nw corner of frame
    close(g.corners[0].p.x, frame.x);
    close(g.corners[0].p.y, frame.y);
    // se corner of frame
    close(g.corners[2].p.x, frame.x + frame.w);
    close(g.corners[2].p.y, frame.y + frame.h);
    // center of frame
    close(g.center.x, frame.x + frame.w / 2);
    close(g.center.y, frame.y + frame.h / 2);
  });

  it('gizmo corners with rotation equal applyAffine(layerAffine(bounds, t), frameCorner)', () => {
    const frame: Rect = { x: 120, y: 60, w: 160, h: 80 };
    const t = T({ rotation: 90 });
    const m = layerAffine(B, t);
    const g = gizmoOf(B, t, 1, frame);
    for (let i = 0; i < 4; i++) {
      const s = CORNER_SIGN[g.corners[i].name];
      const expected = applyAffine(m, {
        x: frame.x + (s.x > 0 ? frame.w : 0),
        y: frame.y + (s.y > 0 ? frame.h : 0),
      });
      close(g.corners[i].p.x, expected.x, 1e-6);
      close(g.corners[i].p.y, expected.y, 1e-6);
    }
  });

  it('scaleFromCorner with frame keeps the frame opposite corner fixed (rotation 0)', () => {
    const frame: Rect = { x: 130, y: 70, w: 140, h: 60 };
    const t0 = T();
    const anchor = oppositeFrameCornerWorld(B, t0, frame, 'se');
    const pointer = { x: anchor.x + 50, y: anchor.y + 30 };
    const t1 = scaleFromCorner({ bounds: B, t0, corner: 'se', anchor, pointer, keepRatio: false, frame });
    // Frame's se corner (opposite of anchor) must stay at anchor
    const aNow = oppositeFrameCornerWorld(B, t1, frame, 'se');
    close(aNow.x, anchor.x, 1e-6);
    close(aNow.y, anchor.y, 1e-6);
  });

  it('scaleFromCorner with frame keeps the frame opposite corner fixed (rotation 30)', () => {
    const frame: Rect = { x: 130, y: 70, w: 140, h: 60 };
    const t0 = T({ rotation: 30 });
    const anchor = oppositeFrameCornerWorld(B, t0, frame, 'nw');
    const pointer = { x: anchor.x - 40, y: anchor.y - 20 };
    const t1 = scaleFromCorner({ bounds: B, t0, corner: 'nw', anchor, pointer, keepRatio: false, frame });
    const aNow = oppositeFrameCornerWorld(B, t1, frame, 'nw');
    close(aNow.x, anchor.x, 1e-6);
    close(aNow.y, anchor.y, 1e-6);
  });

  it('scaleFromCorner without frame is unchanged (no-frame path identical to before)', () => {
    // Same inputs as the existing test but calling without frame — must match exactly.
    const t0 = T({ rotation: 25, x: 5, y: -4 });
    const anchor = oppositeCornerWorld(B, t0, 'se');
    const pointer = { x: anchor.x + 40, y: anchor.y + 25 };
    const t1 = scaleFromCorner({ bounds: B, t0, corner: 'se', anchor, pointer, keepRatio: false });
    const aNow = oppositeCornerWorld(B, t1, 'se');
    close(aNow.x, anchor.x, 1e-6);
    close(aNow.y, anchor.y, 1e-6);
  });
});

describe('rotate and move', () => {
  it('move adds the delta to translation', () => {
    expect(moveTransform(T({ x: 1, y: 2 }), 10, -5)).toMatchObject({ x: 11, y: -3 });
  });

  it('rotation adds the angular travel and snaps to 15° when asked', () => {
    expect(rotateTransform(T({ rotation: 10 }), -90, -60, false).rotation).toBeCloseTo(40);
    expect(rotateTransform(T({ rotation: 10 }), 0, 5, true).rotation).toBe(15);
    expect(rotateTransform(T({ rotation: 10 }), 0, 17, true).rotation).toBe(30);
  });
});

describe('picking', () => {
  const mask = (w: number, h: number, on: (x: number, y: number) => boolean): AlphaMask => {
    const alpha = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) alpha[y * w + x] = on(x, y) ? 255 : 0;
    return { width: w, height: h, alpha };
  };

  it('bounds-only hit test when no mask is available', () => {
    expect(hitLayer(layer(), { x: 150, y: 100 }, undefined)).toBe(true);
    expect(hitLayer(layer(), { x: 10, y: 10 }, undefined)).toBe(false);
  });

  it('alpha-accurate hit test: transparent pixels pass through', () => {
    // Opaque only in the left half of a 2x1 raster.
    const m = mask(2, 1, (x) => x === 0);
    const l = layer({ bounds: { x: 0, y: 0, w: 200, h: 100 } });
    expect(hitLayer(l, { x: 50, y: 50 }, m)).toBe(true);
    expect(hitLayer(l, { x: 150, y: 50 }, m)).toBe(false);
    expect(ALPHA_THRESHOLD).toBeGreaterThan(0);
  });

  it('picks the topmost (last) layer, skipping hidden and locked ones', () => {
    const back = layer({ id: 'back', bounds: { x: 0, y: 0, w: 100, h: 100 } });
    const front = layer({ id: 'front', bounds: { x: 0, y: 0, w: 100, h: 100 } });
    const p = { x: 50, y: 50 };
    expect(pickLayer([back, front], p, () => undefined)?.id).toBe('front');
    expect(pickLayer([back, { ...front, visible: false }], p, () => undefined)?.id).toBe('back');
    expect(pickLayer([back, { ...front, locked: true }], p, () => undefined)?.id).toBe('back');
    expect(pickLayer([back, front], { x: 500, y: 500 }, () => undefined)).toBeNull();
  });

  it('respects the rotated shape, not the unrotated box', () => {
    const l = layer({ bounds: { x: 0, y: 0, w: 100, h: 10 }, transform: T({ rotation: 90 }) });
    // Rotated 90° about (50,5): the long side is now vertical, x≈50 is inside, (5,5) is outside.
    expect(hitLayer(l, { x: 50, y: 40 }, undefined)).toBe(true);
    expect(hitLayer(l, { x: 5, y: 5 }, undefined)).toBe(false);
  });
});
