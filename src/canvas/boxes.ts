// Pure helpers for the bounding-box tool (doc px). Order: 0 = front-most, orders stay 0..n-1.
import type { DraftBox } from '../state/contract';
import type { Rect } from '../types';
import type { Pt } from './coords';

export const MIN_BOX_PX = 4;

export type HandleDir = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

/** Rect spanned by two doc points, clamped to the document. */
export function normalizeRect(a: Pt, b: Pt, docW: number, docH: number): Rect {
  const x1 = clamp(Math.min(a.x, b.x), 0, docW);
  const y1 = clamp(Math.min(a.y, b.y), 0, docH);
  const x2 = clamp(Math.max(a.x, b.x), 0, docW);
  const y2 = clamp(Math.max(a.y, b.y), 0, docH);
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

/** Move a rect by (dx, dy) keeping it inside the document. */
export function moveRect(orig: Rect, dx: number, dy: number, docW: number, docH: number): Rect {
  return {
    x: clamp(orig.x + dx, 0, Math.max(0, docW - orig.w)),
    y: clamp(orig.y + dy, 0, Math.max(0, docH - orig.h)),
    w: orig.w,
    h: orig.h,
  };
}

/** Resize by dragging one handle to pointer p (doc px), clamped to the doc and MIN_BOX_PX. */
export function resizeRect(orig: Rect, dir: HandleDir, p: Pt, docW: number, docH: number): Rect {
  let x1 = orig.x;
  let y1 = orig.y;
  let x2 = orig.x + orig.w;
  let y2 = orig.y + orig.h;
  if (dir.includes('w')) x1 = clamp(p.x, 0, x2 - MIN_BOX_PX);
  if (dir.includes('e')) x2 = clamp(p.x, x1 + MIN_BOX_PX, docW);
  if (dir.includes('n')) y1 = clamp(p.y, 0, y2 - MIN_BOX_PX);
  if (dir.includes('s')) y2 = clamp(p.y, y1 + MIN_BOX_PX, docH);
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

/** Sort by order and renumber 0..n-1 (ties keep their input order). */
export function renumber(boxes: DraftBox[]): DraftBox[] {
  return boxes
    .map((b, i) => ({ b, i }))
    .sort((p, q) => p.b.order - q.b.order || p.i - q.i)
    .map(({ b }, order) => (b.order === order ? b : { ...b, order }));
}

/** New box becomes front-most (order 0); existing boxes move back by one. */
export function addBoxOnTop(boxes: DraftBox[], box: DraftBox): DraftBox[] {
  return [{ ...box, order: 0 }, ...renumber(boxes).map((b) => ({ ...b, order: b.order + 1 }))];
}

export function removeBox(boxes: DraftBox[], id: string): DraftBox[] {
  return renumber(boxes.filter((b) => b.id !== id));
}

let boxCounter = 0;
export function newBoxId(): string {
  boxCounter += 1;
  return `box-${Date.now().toString(36)}-${boxCounter.toString(36)}`;
}
