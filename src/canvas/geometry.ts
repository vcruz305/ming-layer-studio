// Layer geometry shared by the workspace (hit-testing, gizmo, gestures) and the compositor.
// All points are doc px. A layer's world matrix is: p' = c + t + R·S·(p − c), where
// c = bounds centre, t = (transform.x, transform.y), R = rotation (deg, clockwise on screen),
// S = diag(scaleX, scaleY). This is exactly the CSS `translate() rotate() scale()` about the
// bounds centre, and the same order the canvas compositor uses.
import type { Layer, Rect, Transform } from '../types';
import { clampZoom, type Pt, type ViewMap } from './coords';

/** [a, b, c, d, e, f]: x' = a·x + c·y + e, y' = b·x + d·y + f */
export type Affine = readonly [number, number, number, number, number, number];

/** Alpha channel of a raster at its natural size, used for pixel-accurate picking. */
export interface AlphaMask { width: number; height: number; alpha: Uint8Array }

export const ALPHA_THRESHOLD = 8;
export const ROTATE_HANDLE_OFFSET_PX = 28;
export const ROTATE_SNAP_DEG = 15;
export const MIN_SCALE = 0.01;

export type CornerName = 'nw' | 'ne' | 'se' | 'sw';
export const CORNER_SIGN: Record<CornerName, { x: -1 | 1; y: -1 | 1 }> = {
  nw: { x: -1, y: -1 },
  ne: { x: 1, y: -1 },
  se: { x: 1, y: 1 },
  sw: { x: -1, y: 1 },
};

export function centerOf(r: Rect): Pt {
  return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
}

export function layerAffine(bounds: Rect, t: Transform): Affine {
  const c = centerOf(bounds);
  const rad = (t.rotation * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const a = cos * t.scaleX;
  const b = sin * t.scaleX;
  const cc = -sin * t.scaleY;
  const d = cos * t.scaleY;
  const e = c.x + t.x - (a * c.x + cc * c.y);
  const f = c.y + t.y - (b * c.x + d * c.y);
  return [a, b, cc, d, e, f];
}

export function applyAffine(m: Affine, p: Pt): Pt {
  return { x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] };
}

/** Inverse affine; returns null when the matrix is singular (scale 0). */
export function invertAffine(m: Affine): Affine | null {
  const [a, b, c, d, e, f] = m;
  const det = a * d - b * c;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-12) return null;
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
}

/** Doc point → layer-local doc point (the un-transformed bounds space). */
export function toLocal(bounds: Rect, t: Transform, p: Pt): Pt | null {
  const inv = invertAffine(layerAffine(bounds, t));
  return inv ? applyAffine(inv, p) : null;
}

export function layerCorners(bounds: Rect, t: Transform): Pt[] {
  const m = layerAffine(bounds, t);
  const { x, y, w, h } = bounds;
  return [
    applyAffine(m, { x, y }),
    applyAffine(m, { x: x + w, y }),
    applyAffine(m, { x: x + w, y: y + h }),
    applyAffine(m, { x, y: y + h }),
  ];
}

export interface GizmoGeometry {
  corners: { name: CornerName; p: Pt }[];
  topMid: Pt;
  rotate: Pt;
  center: Pt;
}

/**
 * Handle positions in doc px. `zoom` keeps the rotate handle a constant on-screen distance.
 * `frame` (the visible content rect, in the same pre-transform space as `bounds`) replaces the
 * bounds as the handle rectangle; the affine `m` is ALWAYS built from the layer bounds, so the
 * rotation/scale pivot stays the bounds centre no matter what rectangle the handles hug.
 */
export function gizmoOf(bounds: Rect, t: Transform, zoom: number, frame?: Rect): GizmoGeometry {
  const m = layerAffine(bounds, t);
  const f = frame ?? bounds;
  const c = centerOf(f);
  const hw = f.w / 2;
  const hh = f.h / 2;
  const names: CornerName[] = ['nw', 'ne', 'se', 'sw'];
  return {
    corners: names.map((name) => {
      const s = CORNER_SIGN[name];
      return { name, p: applyAffine(m, { x: c.x + s.x * hw, y: c.y + s.y * hh }) };
    }),
    topMid: applyAffine(m, { x: c.x, y: f.y }),
    rotate: applyAffine(m, { x: c.x, y: f.y - ROTATE_HANDLE_OFFSET_PX / Math.max(zoom, 1e-6) }),
    center: applyAffine(m, c),
  };
}

/** World position of the corner diagonally opposite to `corner` (the anchor of a resize). */
export function oppositeCornerWorld(bounds: Rect, t: Transform, corner: CornerName): Pt {
  const s = CORNER_SIGN[corner];
  const c = centerOf(bounds);
  return applyAffine(layerAffine(bounds, t), { x: c.x - s.x * bounds.w / 2, y: c.y - s.y * bounds.h / 2 });
}

/** Like `oppositeCornerWorld`, but the frame replaces the bounds as the rectangle (anchor of a
 * content-corner resize). The affine is still built from the layer bounds. */
export function oppositeFrameCornerWorld(bounds: Rect, t: Transform, frame: Rect, corner: CornerName): Pt {
  const s = CORNER_SIGN[corner];
  const c = centerOf(frame);
  return applyAffine(layerAffine(bounds, t), { x: c.x - s.x * frame.w / 2, y: c.y - s.y * frame.h / 2 });
}

export function angleDeg(dx: number, dy: number): number {
  return (Math.atan2(dy, dx) * 180) / Math.PI;
}

export function moveTransform(t0: Transform, dx: number, dy: number): Transform {
  return { ...t0, x: t0.x + dx, y: t0.y + dy };
}

/** Rotation gesture: add the pointer's angular travel around the layer centre. */
export function rotateTransform(t0: Transform, startAngle: number, nowAngle: number, snap: boolean): Transform {
  let rot = t0.rotation + (nowAngle - startAngle);
  if (snap) rot = Math.round(rot / ROTATE_SNAP_DEG) * ROTATE_SNAP_DEG;
  return { ...t0, rotation: rot };
}

/**
 * Anchored corner scale. `anchor` is the opposite corner's world point captured at gesture start,
 * so it stays put while the dragged corner follows the pointer (exactly, in the layer's rotated
 * frame). `keepRatio` scales both axes by the mean of the two factors.
 *
 * `frame` (the visible content rect, pre-transform space) replaces the bounds as the rectangle
 * being scaled: the size factors divide the frame's w/h, and the pin keeps the frame's opposite
 * corner fixed. The resulting transform is still about the bounds centre (same affine as before).
 * Without `frame` the maths is identical to scaling the bounds themselves.
 */
export function scaleFromCorner(args: {
  bounds: Rect; t0: Transform; corner: CornerName; anchor: Pt; pointer: Pt; keepRatio: boolean; frame?: Rect;
}): Transform {
  const { bounds, t0, corner, anchor, pointer, keepRatio, frame } = args;
  const s = CORNER_SIGN[corner];
  const rad = (t0.rotation * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  // v = Rᵀ (pointer − anchor) = S'·(sx·fw, sy·fh)  ⇒  S' = v / (corner sign · frame size)
  const dx = pointer.x - anchor.x;
  const dy = pointer.y - anchor.y;
  const vx = cos * dx + sin * dy;
  const vy = -sin * dx + cos * dy;
  const bw = Math.max((frame ?? bounds).w, 1e-6);
  const bh = Math.max((frame ?? bounds).h, 1e-6);
  let sx = Math.max(MIN_SCALE, (vx * s.x) / bw);
  let sy = Math.max(MIN_SCALE, (vy * s.y) / bh);
  if (keepRatio) {
    const k = (sx / t0.scaleX + sy / t0.scaleY) / 2;
    sx = Math.max(MIN_SCALE, t0.scaleX * k);
    sy = Math.max(MIN_SCALE, t0.scaleY * k);
  }
  // Keep the (frame's) opposite corner pinned: t' = anchor − c − R·S'·q_opp, where c is the
  // BOUNDS centre (the pivot) and q_opp = frameOppCorner − c, so the pinned point lands on the
  // frame's opposite corner while the scale stays about the bounds centre.
  const c = centerOf(bounds);
  const fc = centerOf(frame ?? bounds);
  const qx = fc.x - c.x - (s.x * bw) / 2;
  const qy = fc.y - c.y - (s.y * bh) / 2;
  const rx = cos * (sx * qx) - sin * (sy * qy);
  const ry = sin * (sx * qx) + cos * (sy * qy);
  return { x: anchor.x - c.x - rx, y: anchor.y - c.y - ry, scaleX: sx, scaleY: sy, rotation: t0.rotation };
}

export function hitBounds(bounds: Rect, p: Pt): boolean {
  return p.x >= bounds.x && p.y >= bounds.y && p.x <= bounds.x + bounds.w && p.y <= bounds.y + bounds.h;
}

/** Does the doc point hit this layer? Alpha-accurate when the mask is available, else bounds. */
export function hitLayer(layer: Pick<Layer, 'bounds' | 'transform'>, p: Pt, mask?: AlphaMask | null): boolean {
  const lp = toLocal(layer.bounds, layer.transform, p);
  if (!lp || !hitBounds(layer.bounds, lp)) return false;
  if (!mask || mask.width <= 0 || mask.height <= 0) return true;
  const b = layer.bounds;
  const px = Math.min(mask.width - 1, Math.max(0, Math.floor(((lp.x - b.x) / Math.max(b.w, 1e-9)) * mask.width)));
  const py = Math.min(mask.height - 1, Math.max(0, Math.floor(((lp.y - b.y) / Math.max(b.h, 1e-9)) * mask.height)));
  return mask.alpha[py * mask.width + px] >= ALPHA_THRESHOLD;
}

/** Topmost visible, unlocked layer under p. `layers` is BACK-to-FRONT. */
export function pickLayer(layers: Layer[], p: Pt, maskFor: (l: Layer) => AlphaMask | null | undefined): Layer | null {
  for (let i = layers.length - 1; i >= 0; i--) {
    const l = layers[i];
    if (!l.visible || l.locked) continue;
    if (hitLayer(l, p, maskFor(l))) return l;
  }
  return null;
}

// ---------------------------------------------------------------- exploded view (floating cards)
// Each visible layer is a card: a box the size of the layer's content (its alpha box, or its bounds
// for vector/text), holding the layer at the same doc position, so pixels stay where they were.
// The cards sit on one rig, which turns about the doc centre (rotateX then rotateY) while each card
// is pushed back or forward along the rig's Z by its depth. The stage perspective projects it.

/** Rig rotation at full explode, deg. Negative Y puts the front (last) layers on the left, near the viewer.
 * Kept close to front-facing so the cards read as a coherent diagonal stack (reference look). */
export const EXPLODE_ROTATE_Y_DEG = -30;
export const EXPLODE_ROTATE_X_DEG = -10;
/** Plane spacing and total depth budget, as fractions of the larger doc side. The budget caps the
 * whole stack's depth relative to the doc width so even the nearest card stays part of the group. */
export const EXPLODE_SPACING = 0.26;
export const EXPLODE_STACK_BUDGET = 0.62;
/** 0 = uniform gaps. Higher compresses the gaps progressively toward the viewer (gap i shrinks with
 * i), keeping the front cards near the stack instead of flying away from it. The stack still spans
 * exactly ±span/2, so the fit and the centred projection are unchanged. */
export const EXPLODE_FRONT_COMPRESSION = 0.5;
/** CSS perspective distance, as a multiple of the larger doc side. The perspective origin is the doc centre. */
export const EXPLODE_PERSPECTIVE = 2.6;
/** Doc px added around each layer's content box, so anti-aliased edges sit inside the card. */
export const CARD_PAD = 2;
/** Card corner radius and outline width, screen px (converted to doc px by the zoom at draw time). */
export const CARD_RADIUS_PX = 14;
export const CARD_OUTLINE_PX = 1.5;
/** Screen px kept clear around the fitted stack (wide and narrow viewports). */
export const EXPLODE_PAD_PX = 28;
export const EXPLODE_PAD_NARROW_PX = 16;
/** Viewports narrower than this use the narrow padding. */
export const EXPLODE_NARROW_VIEWPORT = 480;

/**
 * One plane of the exploded stack: the layer's bounds and transform, and its content rect (absolute
 * doc px at identity, from the alpha box) when known. Without `content` the bounds are used.
 */
export interface ExplodePlane {
  bounds: Rect;
  transform: Transform;
  name?: string;
  content?: Rect;
}

const clamp01 = (e: number): number => (Number.isFinite(e) ? Math.min(1, Math.max(0, e)) : 0);

/** Distance between neighbouring cards along the rig's Z (doc px at full explode). */
export function explodeSpacing(count: number, docMax: number): number {
  if (count <= 1) return docMax * EXPLODE_SPACING;
  return Math.min(docMax * EXPLODE_SPACING, (docMax * EXPLODE_STACK_BUDGET) / (count - 1));
}

/** Depth of card `index` of `count` at full explode, centred on z = 0 (higher index = nearer the
 * viewer). Gaps shrink toward the front (`EXPLODE_FRONT_COMPRESSION`), so the nearest planes stay
 * with the group; the stack still spans exactly ±(count − 1)·spacing/2. */
export function cardDepth(index: number, count: number, docMax: number): number {
  if (count <= 1) return 0;
  const spacing = explodeSpacing(count, docMax);
  const span = (count - 1) * spacing;
  if (count === 2 || EXPLODE_FRONT_COMPRESSION <= 0) {
    return (index - (count - 1) / 2) * spacing;
  }
  // Gap between cards i and i+1 gets weight 1 − c·i/(count − 2): the back gaps are the widest and
  // the front gaps the tightest. Normalised so the cumulative depth lands exactly on ±span/2.
  let cum = 0;
  let total = 0;
  for (let i = 0; i < count - 1; i++) {
    const w = 1 - EXPLODE_FRONT_COMPRESSION * (i / (count - 2));
    if (i < index) cum += w;
    total += w;
  }
  return span * (cum / total - 0.5);
}

/** Perspective distance (doc px) of the exploded stage. Mirrors the `perspective` CSS on the stage. */
export function perspectiveDistance(docMax: number): number {
  return docMax * EXPLODE_PERSPECTIVE;
}

/** The content rect (absolute doc px) of a plane, or its bounds when no content box is known. */
export function planeContent(p: ExplodePlane): Rect {
  return p.content ?? p.bounds;
}

/**
 * Card rect (doc px, axis-aligned): the content rect after the layer's own transform, padded by
 * CARD_PAD. At identity transform this is the content rect itself. The plane inside the card sits at
 * (bounds.x − card.x, bounds.y − card.y), so the layer's pixels land exactly where the flat composite puts them.
 */
export function cardRectOf(p: ExplodePlane): Rect {
  const c = planeContent(p);
  const m = layerAffine(p.bounds, p.transform);
  const pts = [
    applyAffine(m, { x: c.x, y: c.y }),
    applyAffine(m, { x: c.x + c.w, y: c.y }),
    applyAffine(m, { x: c.x + c.w, y: c.y + c.h }),
    applyAffine(m, { x: c.x, y: c.y + c.h }),
  ];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const q of pts) {
    minX = Math.min(minX, q.x);
    minY = Math.min(minY, q.y);
    maxX = Math.max(maxX, q.x);
    maxY = Math.max(maxY, q.y);
  }
  return { x: minX - CARD_PAD, y: minY - CARD_PAD, w: maxX - minX + 2 * CARD_PAD, h: maxY - minY + 2 * CARD_PAD };
}

export interface ExplodeCard { rect: Rect; depth: number }

/** The cards of a stack, in plane order (back-to-front), at full explode depths. */
export function explodeCards(planes: ExplodePlane[], stage: { w: number; h: number }): ExplodeCard[] {
  const docMax = Math.max(stage.w, stage.h, 1);
  return planes.map((p, i) => ({ rect: cardRectOf(p), depth: cardDepth(i, planes.length, docMax) }));
}

/** CSS for the rig at amount `e` (0 = identity). Matches projectCardPoint. */
export function explodeRigCss(e: number): string {
  const k = clamp01(e);
  if (k <= 0) return 'none';
  return `rotateX(${(EXPLODE_ROTATE_X_DEG * k).toFixed(3)}deg) rotateY(${(EXPLODE_ROTATE_Y_DEG * k).toFixed(3)}deg)`;
}

/** CSS for one card's depth at amount `e`. */
export function explodeCardCss(depth: number, e: number): string {
  const k = clamp01(e);
  if (k <= 0) return 'none';
  return `translateZ(${(depth * k).toFixed(2)}px)`;
}

/**
 * Stage px of a doc point (x, y) on a card at depth `depth`, at amount `e`. Mirrors the CSS the
 * workspace emits: translateZ on the card, then rotateX·rotateY on the rig about the doc centre,
 * then the stage perspective about the same centre.
 */
export function projectCardPoint(x: number, y: number, depth: number, e: number, stage: { w: number; h: number }): Pt {
  const k = clamp01(e);
  const cx = stage.w / 2;
  const cy = stage.h / 2;
  let X = x - cx;
  let Y = y - cy;
  let Z = depth * k;
  if (k > 0) {
    const ry = (EXPLODE_ROTATE_Y_DEG * k * Math.PI) / 180;
    const rx = (EXPLODE_ROTATE_X_DEG * k * Math.PI) / 180;
    // rotateX(rx) rotateY(ry): the Y rotation is applied first.
    const x1 = Math.cos(ry) * X + Math.sin(ry) * Z;
    const z1 = -Math.sin(ry) * X + Math.cos(ry) * Z;
    const y2 = Math.cos(rx) * Y - Math.sin(rx) * z1;
    const z2 = Math.sin(rx) * Y + Math.cos(rx) * z1;
    X = x1;
    Y = y2;
    Z = z2;
  }
  const d = perspectiveDistance(Math.max(stage.w, stage.h, 1));
  const f = d / (d - Z);
  return { x: cx + X * f, y: cy + Y * f };
}

/** Stage px bounds of every card at amount `e` (the projected card corners). Null for no cards. */
export function explodedBoundsOf(cards: ExplodeCard[], stage: { w: number; h: number }, e: number): Rect | null {
  if (cards.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const c of cards) {
    const r = c.rect;
    for (const [x, y] of [[r.x, r.y], [r.x + r.w, r.y], [r.x + r.w, r.y + r.h], [r.x, r.y + r.h]] as const) {
      const q = projectCardPoint(x, y, c.depth, e, stage);
      minX = Math.min(minX, q.x);
      minY = Math.min(minY, q.y);
      maxX = Math.max(maxX, q.x);
      maxY = Math.max(maxY, q.y);
    }
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

/** View (zoom/pan) that fits a stage-px box in the viewport, centred, with the screen padding kept clear. */
export function explodedCamera(bbox: Rect, vpW: number, vpH: number): ViewMap {
  const pad = vpW < EXPLODE_NARROW_VIEWPORT ? EXPLODE_PAD_NARROW_PX : EXPLODE_PAD_PX;
  const aw = Math.max(1, vpW - 2 * pad);
  const ah = Math.max(1, vpH - 2 * pad);
  const zoom = clampZoom(Math.min(aw / Math.max(bbox.w, 1e-6), ah / Math.max(bbox.h, 1e-6)));
  const bx = bbox.x + bbox.w / 2;
  const by = bbox.y + bbox.h / 2;
  return { zoom, panX: vpW / 2 - bx * zoom, panY: vpH / 2 - by * zoom };
}

/**
 * The camera that frames the exploded stack at amount `e` in a viewport. Shared by the store's fit
 * and the workspace's live refit. Null when there are no planes.
 */
export function explodedFit(planes: ExplodePlane[], stage: { w: number; h: number }, e: number, vpW: number, vpH: number): ViewMap | null {
  const bb = explodedBoundsOf(explodeCards(planes, stage), stage, e);
  return bb ? explodedCamera(bb, vpW, vpH) : null;
}

/** The layer's own transform as a CSS string (matches the canvas compositor). */
export function layerCss(t: Transform): string {
  return `translate(${t.x}px, ${t.y}px) rotate(${t.rotation}deg) scale(${t.scaleX}, ${t.scaleY})`;
}
