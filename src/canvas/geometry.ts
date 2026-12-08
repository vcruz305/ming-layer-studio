// Layer geometry shared by the workspace (hit-testing, gizmo, gestures) and the compositor.
// All points are doc px. A layer's world matrix is: p' = c + t + R·S·(p − c), where
// c = bounds centre, t = (transform.x, transform.y), R = rotation (deg, clockwise on screen),
// S = diag(scaleX, scaleY). This is exactly the CSS `translate() rotate() scale()` about the
// bounds centre, and the same order the canvas compositor uses.
import type { Layer, Rect, Transform } from '../types';
import type { Pt } from './coords';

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

/** Handle positions in doc px. `zoom` keeps the rotate handle a constant on-screen distance. */
export function gizmoOf(bounds: Rect, t: Transform, zoom: number): GizmoGeometry {
  const m = layerAffine(bounds, t);
  const c = centerOf(bounds);
  const hw = bounds.w / 2;
  const hh = bounds.h / 2;
  const names: CornerName[] = ['nw', 'ne', 'se', 'sw'];
  return {
    corners: names.map((name) => {
      const s = CORNER_SIGN[name];
      return { name, p: applyAffine(m, { x: c.x + s.x * hw, y: c.y + s.y * hh }) };
    }),
    topMid: applyAffine(m, { x: c.x, y: bounds.y }),
    rotate: applyAffine(m, { x: c.x, y: bounds.y - ROTATE_HANDLE_OFFSET_PX / Math.max(zoom, 1e-6) }),
    center: applyAffine(m, c),
  };
}

/** World position of the corner diagonally opposite to `corner` (the anchor of a resize). */
export function oppositeCornerWorld(bounds: Rect, t: Transform, corner: CornerName): Pt {
  const s = CORNER_SIGN[corner];
  const c = centerOf(bounds);
  return applyAffine(layerAffine(bounds, t), { x: c.x - s.x * bounds.w / 2, y: c.y - s.y * bounds.h / 2 });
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
 */
export function scaleFromCorner(args: {
  bounds: Rect; t0: Transform; corner: CornerName; anchor: Pt; pointer: Pt; keepRatio: boolean;
}): Transform {
  const { bounds, t0, corner, anchor, pointer, keepRatio } = args;
  const s = CORNER_SIGN[corner];
  const rad = (t0.rotation * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  // v = Rᵀ (pointer − anchor) = S'·(sx·w, sy·h)  ⇒  S' = v / (corner sign · size)
  const dx = pointer.x - anchor.x;
  const dy = pointer.y - anchor.y;
  const vx = cos * dx + sin * dy;
  const vy = -sin * dx + cos * dy;
  const bw = Math.max(bounds.w, 1e-6);
  const bh = Math.max(bounds.h, 1e-6);
  let sx = Math.max(MIN_SCALE, (vx * s.x) / bw);
  let sy = Math.max(MIN_SCALE, (vy * s.y) / bh);
  if (keepRatio) {
    const k = (sx / t0.scaleX + sy / t0.scaleY) / 2;
    sx = Math.max(MIN_SCALE, t0.scaleX * k);
    sy = Math.max(MIN_SCALE, t0.scaleY * k);
  }
  // Keep the opposite corner pinned: t' = anchor − c − R·S'·q_opp, with q_opp = −sign·size/2.
  const c = centerOf(bounds);
  const qx = (-s.x * bw) / 2;
  const qy = (-s.y * bh) / 2;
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

export const EXPLODE_TILT_DEG = 56;
export const EXPLODE_TWIST_DEG = -32;
export const EXPLODE_SPACING = 0.11; // fraction of the larger doc side between planes

/**
 * CSS transform for a plane in the exploded view. `e` in 0..1 (0 → 'none').
 * Planes are centred around z = 0 and tilt/twist together, so the stack floats along a rotated axis.
 */
export function explodeTransform(index: number, count: number, e: number, docMax: number): string {
  const k = Math.min(1, Math.max(0, Number.isFinite(e) ? e : 0));
  if (k <= 0) return 'none';
  const z = (index - (count - 1) / 2) * docMax * EXPLODE_SPACING * k;
  return `rotateX(${(EXPLODE_TILT_DEG * k).toFixed(3)}deg) rotateZ(${(EXPLODE_TWIST_DEG * k).toFixed(3)}deg) translateZ(${z.toFixed(2)}px)`;
}

/** The layer's own transform as a CSS string (matches the canvas compositor). */
export function layerCss(t: Transform): string {
  return `translate(${t.x}px, ${t.y}px) rotate(${t.rotation}deg) scale(${t.scaleX}, ${t.scaleY})`;
}
