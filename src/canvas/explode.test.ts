import { describe, expect, it } from 'vitest';
import type { Transform } from '../types';
import { IDENTITY } from '../types';
import {
  cardDepth, cardRectOf, explodedBoundsOf, explodedCamera, explodedFit, explodeCardCss, explodeCards, explodeRigCss,
  explodeSpacing, perspectiveDistance, planeContent, projectCardPoint, CARD_PAD, EXPLODE_PAD_NARROW_PX, EXPLODE_PAD_PX,
  EXPLODE_NARROW_VIEWPORT, EXPLODE_ROTATE_X_DEG, EXPLODE_ROTATE_Y_DEG, EXPLODE_SPACING, EXPLODE_STACK_BUDGET,
  type ExplodePlane,
} from './geometry';

const W = 1152;
const H = 864;
const stage = { w: W, h: H };
const docMax = W;
const T = (over: Partial<Transform> = {}): Transform => ({ ...IDENTITY, ...over });
const plane = (over: Partial<ExplodePlane> = {}): ExplodePlane => ({ bounds: { x: 0, y: 0, w: W, h: H }, transform: T(), ...over });
const near = (a: number, b: number, eps = 1e-6) => expect(Math.abs(a - b)).toBeLessThan(eps);

describe('card depth', () => {
  it('spacing is capped per plane and shrinks so the stack stays inside the depth budget', () => {
    expect(explodeSpacing(2, 1000)).toBeCloseTo(1000 * EXPLODE_SPACING, 6);
    expect(explodeSpacing(11, 1000)).toBeCloseTo((1000 * EXPLODE_STACK_BUDGET) / 10, 6);
    expect(explodeSpacing(11, 1000) * 10).toBeLessThanOrEqual(1000 * EXPLODE_STACK_BUDGET + 1e-9);
  });

  it('is centred on z = 0 and grows with index (higher index = nearer the viewer)', () => {
    const n = 6;
    const d = Array.from({ length: n }, (_, i) => cardDepth(i, n, docMax));
    for (let i = 1; i < n; i++) expect(d[i]).toBeGreaterThan(d[i - 1]);
    near(d[0] + d[n - 1], 0, 1e-9);
  });

  it('compresses the gaps toward the viewer so the front cards stay with the group', () => {
    const n = 6;
    const d = Array.from({ length: n }, (_, i) => cardDepth(i, n, docMax));
    const gaps = d.slice(1).map((v, i) => v - d[i]);
    for (let i = 1; i < gaps.length; i++) expect(gaps[i]).toBeLessThan(gaps[i - 1]);
    // The stack still spans the full depth budget, centred on zero.
    const spacing = explodeSpacing(n, docMax);
    const span = (n - 1) * spacing;
    near(d[0], -span / 2, 1e-6);
    near(d[n - 1], span / 2, 1e-6);
    // The front gap is tighter than the uniform spacing, the back gap wider.
    expect(gaps[gaps.length - 1]).toBeLessThan(spacing);
    expect(gaps[0]).toBeGreaterThan(spacing);
  });

  it('two-card stacks keep the plain centred depths (no compression to profile)', () => {
    const spacing = explodeSpacing(2, docMax);
    near(cardDepth(0, 2, docMax), -spacing / 2, 1e-9);
    near(cardDepth(1, 2, docMax), spacing / 2, 1e-9);
  });

  it('scales with the doc size', () => {
    near(cardDepth(5, 6, 2000), 2 * cardDepth(5, 6, 1000), 1e-9);
  });
});

describe('card geometry', () => {
  it('a card at identity transform is its content rect, padded', () => {
    const content = { x: 100, y: 50, w: 200, h: 120 };
    const r = cardRectOf(plane({ content }));
    expect(r.x).toBeCloseTo(100 - CARD_PAD, 9);
    expect(r.y).toBeCloseTo(50 - CARD_PAD, 9);
    expect(r.w).toBeCloseTo(200 + 2 * CARD_PAD, 9);
    expect(r.h).toBeCloseTo(120 + 2 * CARD_PAD, 9);
  });

  it('without a content box the card is the layer bounds (vector and text layers, unknown rasters)', () => {
    const p = plane({ bounds: { x: 10, y: 20, w: 300, h: 150 } });
    expect(planeContent(p)).toEqual(p.bounds);
    const r = cardRectOf(p);
    expect(r.x).toBeCloseTo(10 - CARD_PAD, 9);
    expect(r.w).toBeCloseTo(300 + 2 * CARD_PAD, 9);
  });

  it('a rotated or moved layer gives a card that contains its transformed content', () => {
    const bounds = { x: 0, y: 0, w: 200, h: 100 };
    const content = { x: 0, y: 0, w: 200, h: 100 };
    const r = cardRectOf(plane({ bounds, content, transform: T({ rotation: 90, x: 30 }) }));
    // A 200x100 box rotated 90° about (100,50) becomes 100 wide and 200 tall, shifted right by 30.
    near(r.w, 100 + 2 * CARD_PAD, 1e-6);
    near(r.h, 200 + 2 * CARD_PAD, 1e-6);
    near(r.x, 100 + 30 - 50 - CARD_PAD, 1e-6);
  });

  it('the card rect is a bounding box that never clips the (scaled) content', () => {
    const r = cardRectOf(plane({ bounds: { x: 0, y: 0, w: 100, h: 100 }, content: { x: 0, y: 0, w: 100, h: 100 }, transform: T({ scaleX: 2, scaleY: 0.5 }) }));
    near(r.w, 200 + 2 * CARD_PAD, 1e-6);
    near(r.h, 50 + 2 * CARD_PAD, 1e-6);
  });

  it('explodeCards gives one card per plane in plane order, with depths from cardDepth', () => {
    const cards = explodeCards([plane(), plane(), plane()], stage);
    expect(cards).toHaveLength(3);
    cards.forEach((c, i) => near(c.depth, cardDepth(i, 3, docMax), 1e-9));
  });
});

describe('exploded projection (matches the CSS the workspace emits)', () => {
  it('at amount 0 every point projects to itself, whatever the depth', () => {
    const p = projectCardPoint(100, 200, 500, 0, stage);
    near(p.x, 100, 1e-9);
    near(p.y, 200, 1e-9);
    expect(explodeRigCss(0)).toBe('none');
    expect(explodeCardCss(500, 0)).toBe('none');
  });

  it('the rig CSS interpolates the angles with the amount', () => {
    expect(explodeRigCss(1)).toBe(`rotateX(${EXPLODE_ROTATE_X_DEG.toFixed(3)}deg) rotateY(${EXPLODE_ROTATE_Y_DEG.toFixed(3)}deg)`);
    expect(explodeRigCss(0.5)).toContain(`rotateY(${(EXPLODE_ROTATE_Y_DEG / 2).toFixed(3)}deg)`);
    expect(explodeCardCss(120, 0.5)).toBe('translateZ(60.00px)');
  });

  it('front (higher-index) cards land left of and lower than back cards at full explode', () => {
    const n = 6;
    const at = (i: number) => projectCardPoint(W / 2, H / 2, cardDepth(i, n, docMax), 1, stage);
    expect(at(n - 1).x).toBeLessThan(at(0).x); // the stack recedes towards the upper right
    expect(at(n - 1).y).toBeGreaterThan(at(0).y); // near = lower on screen (reference look)
    for (let i = 1; i < n; i++) expect(at(i).x).toBeLessThan(at(i - 1).x);
  });

  it('the rig rotation is about the doc centre: the centre of a card at depth 0 stays put', () => {
    const p = projectCardPoint(W / 2, H / 2, 0, 1, stage);
    near(p.x, W / 2, 1e-9);
    near(p.y, H / 2, 1e-9);
  });

  it('bounds grow with the amount and contain the card centres', () => {
    const cards = explodeCards(Array.from({ length: 6 }, () => plane()), stage);
    const b0 = explodedBoundsOf(cards, stage, 0)!;
    const b1 = explodedBoundsOf(cards, stage, 1)!;
    expect(b1.w * b1.h).toBeGreaterThan(b0.w * b0.h);
    expect(b0.x).toBeCloseTo(-CARD_PAD, 6);
  });

  it('perspective distance is a multiple of the larger doc side', () => {
    expect(perspectiveDistance(1000)).toBeGreaterThan(1000);
  });
});

describe('exploded camera', () => {
  it('fits a box inside the viewport with padding, centred', () => {
    const bb = { x: -200, y: -100, w: 1600, h: 1000 };
    const v = explodedCamera(bb, 1440, 900);
    const left = bb.x * v.zoom + v.panX;
    const top = bb.y * v.zoom + v.panY;
    const right = (bb.x + bb.w) * v.zoom + v.panX;
    const bottom = (bb.y + bb.h) * v.zoom + v.panY;
    expect(left).toBeGreaterThanOrEqual(EXPLODE_PAD_PX - 1e-6);
    expect(top).toBeGreaterThanOrEqual(EXPLODE_PAD_PX - 1e-6);
    expect(right).toBeLessThanOrEqual(1440 - EXPLODE_PAD_PX + 1e-6);
    expect(bottom).toBeLessThanOrEqual(900 - EXPLODE_PAD_PX + 1e-6);
    near((left + right) / 2, 720, 1e-6);
  });

  it('uses the narrow padding below the narrow viewport width', () => {
    const bb = { x: 0, y: 0, w: 2000, h: 100 };
    const v = explodedCamera(bb, EXPLODE_NARROW_VIEWPORT - 1, 900);
    expect(bb.x * v.zoom + v.panX).toBeGreaterThanOrEqual(EXPLODE_PAD_NARROW_PX - 1e-6);
  });

  it('stays finite for a degenerate viewport', () => {
    const v = explodedCamera({ x: 0, y: 0, w: 100, h: 100 }, 0, 0);
    expect(Number.isFinite(v.zoom)).toBe(true);
    expect(Number.isFinite(v.panX)).toBe(true);
  });

  it('explodedFit is null without planes and frames the stack otherwise', () => {
    expect(explodedFit([], stage, 1, 1440, 900)).toBeNull();
    const v = explodedFit([plane(), plane(), plane()], stage, 1, 1440, 900)!;
    expect(v.zoom).toBeGreaterThan(0);
    expect(Number.isFinite(v.panX)).toBe(true);
  });

  it('fits the content boxes, not the full layer bounds: small content gives a larger zoom', () => {
    const small = { x: 500, y: 300, w: 120, h: 90 };
    const full = explodedFit([plane(), plane()], stage, 1, 1000, 700)!;
    const tight = explodedFit([plane({ content: small }), plane({ content: small })], stage, 1, 1000, 700)!;
    expect(tight.zoom).toBeGreaterThan(full.zoom);
  });
});
