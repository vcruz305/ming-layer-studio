// Pure helpers for Decompose-bbox box lists. order 0 = front-most (matches BBoxTarget.order).
import type { DraftBox } from '../state/contract';

/** Sort by order and renumber 0..n-1. */
export function normalizeOrders(boxes: DraftBox[]): DraftBox[] {
  return [...boxes].sort((a, b) => a.order - b.order).map((b, i) => ({ ...b, order: i }));
}

/** Move one box toward the front (delta -1) or back (delta +1). Returns the input order if at an edge. */
export function moveBox(boxes: DraftBox[], id: string, delta: -1 | 1): DraftBox[] {
  const sorted = normalizeOrders(boxes);
  const i = sorted.findIndex((b) => b.id === id);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= sorted.length) return sorted;
  const next = [...sorted];
  [next[i], next[j]] = [next[j], next[i]];
  return next.map((b, k) => ({ ...b, order: k }));
}

export function removeBox(boxes: DraftBox[], id: string): DraftBox[] {
  return normalizeOrders(boxes.filter((b) => b.id !== id));
}

export function renameBox(boxes: DraftBox[], id: string, name: string): DraftBox[] {
  return boxes.map((b) => (b.id === id ? { ...b, name } : b));
}

/** Unique default name: "Object 1", "Object 2", ... */
export function nextBoxName(boxes: DraftBox[]): string {
  const used = new Set(boxes.map((b) => b.name));
  let n = boxes.length + 1;
  while (used.has(`Object ${n}`)) n++;
  return `Object ${n}`;
}
