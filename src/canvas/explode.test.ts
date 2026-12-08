import { describe, expect, it } from 'vitest';
import type { Layer, Transform } from '../types';
import { IDENTITY } from '../types';
import {
  explodedBounds, explodedCamera, explodeLabelReserve, explodeSpacing, projectPlanePoint, EXPLODE_LABEL_MIN_VIEWPORT,
  EXPLODE_PAD_PX, perspectiveDistance,
} from './geometry';

const W = 1152;
const H = 864;
const stage = { w: W, h: H };
const bounds = { x: 0, y: 0, w: W, h: H };
const T = (over: Partial<Transform> = {}): Transform => ({ ...IDENTITY, ...over });

function plane(over: Partial<Layer> = {}): Pick<Layer, 'bounds' | 'transform'> {
  return { bounds, transform: T(), ...over };
}

const near = (a: number, b: number, eps = 1e-6) => expect(Math.abs(a - b)).toBeLessThan(eps);

describe('exploded projection', () => {
  it('at e = 0 a plane projects onto its own (transformed) bounds, untouched by perspective', () => {
    const p = projectPlanePoint(bounds, T({ x: 30, y: -10 }), 2, 6, 0, stage, 0, 0);
    near(p.x, 30);
    near(p.y, -10);
    const q = projectPlanePoint(bounds, IDENTITY, 0, 6, 0, stage, W, H);
    near(q.x, W);
    near(q.y, H);
  });

  it('the front (top) plane rises above the back plane on screen, and spacing is monotonic', () => {
    // rotateX(+a) maps +z (towards the viewer) to −y on screen, so the top layer climbs.
    const n = 5;
    const c = (i: number) => projectPlanePoint(bounds, IDENTITY, i, n, 1, stage, W / 2, H / 2);
    expect(c(n - 1).y).toBeLessThan(c(0).y);
    for (let i = 1; i < n; i++) expect(c(i).y).toBeLessThan(c(i - 1).y);
  });


  it('spacing shrinks with layer count so the stack stays inside the budget', () => {
    expect(explodeSpacing(2, 1000)).toBeCloseTo(110, 6); // capped at 0.11 · docMax
    expect(explodeSpacing(11, 640)).toBeCloseTo((640 * 0.85) / 10, 6); // budget-limited
    expect(explodeSpacing(11, 640) * 10).toBeLessThanOrEqual(640 * 0.85 + 1e-9);
  });

  it('bounds grow as the amount grows, and contain the assembled plane', () => {
    const planes = [plane(), plane(), plane(), plane(), plane(), plane()];
    const b0 = explodedBounds(planes, stage, 0)!;
    const b1 = explodedBounds(planes, stage, 1)!;
    expect(b1.w * b1.h).toBeGreaterThan(b0.w * b0.h);
    expect(b1.x).toBeLessThanOrEqual(0);
    expect(b1.y).toBeLessThanOrEqual(0);
    expect(b1.x + b1.w).toBeGreaterThanOrEqual(W);
    expect(b1.y + b1.h).toBeGreaterThanOrEqual(H);
  });

  it('the perspective divisor uses the CSS perspective distance', () => {
    // A corner on a plane in front (z > 0) is pushed outwards from the perspective origin.
    const d = perspectiveDistance(Math.max(W, H));
    const front = projectPlanePoint(bounds, IDENTITY, 5, 6, 1, stage, 0, 0);
    expect(d).toBeGreaterThan(0);
    expect(front.x).toBeLessThan(0);
  });
});

describe('exploded camera', () => {
  it('fits the bounding box inside the viewport with padding and callout room', () => {
    const bb = { x: -200, y: -100, w: 1600, h: 1000 };
    const vpW = 1400;
    const vpH = 800;
    const v = explodedCamera(bb, vpW, vpH);
    const left = bb.x * v.zoom + v.panX;
    const top = bb.y * v.zoom + v.panY;
    const right = (bb.x + bb.w) * v.zoom + v.panX;
    const bottom = (bb.y + bb.h) * v.zoom + v.panY;
    expect(left).toBeGreaterThanOrEqual(EXPLODE_PAD_PX - 1e-6);
    expect(top).toBeGreaterThanOrEqual(EXPLODE_PAD_PX - 1e-6);
    expect(bottom).toBeLessThanOrEqual(vpH - EXPLODE_PAD_PX + 1e-6);
    // The right edge stops short of the callout column.
    expect(right).toBeLessThanOrEqual(vpW - EXPLODE_PAD_PX - explodeLabelReserve(vpW) + 1e-6);
  });

  it('drops the callout reserve in narrow viewports', () => {
    expect(explodeLabelReserve(EXPLODE_LABEL_MIN_VIEWPORT - 1)).toBe(0);
    expect(explodeLabelReserve(EXPLODE_LABEL_MIN_VIEWPORT)).toBeGreaterThan(0);
  });

  it('stays finite for a degenerate viewport', () => {
    const v = explodedCamera({ x: 0, y: 0, w: 100, h: 100 }, 0, 0);
    expect(Number.isFinite(v.zoom)).toBe(true);
    expect(Number.isFinite(v.panX)).toBe(true);
  });
});
