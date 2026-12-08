// Undo/redo as immutable snapshots of doc.layers (owner A3).
// Snapshots are arrays of Layer objects that are never mutated; unchanged layers are shared between
// snapshots, and Blobs/object URLs are referenced, never copied.
import type { Layer } from '../types';

export type Snapshot = Layer[];

export interface History {
  past: Snapshot[];
  future: Snapshot[];
}

export const HISTORY_CAP = 100;
export const EMPTY_HISTORY: History = { past: [], future: [] };

/** Record `before` as an undo step. Any new edit invalidates the redo stack. */
export function recordEdit(h: History, before: Snapshot, cap: number = HISTORY_CAP): History {
  return { past: [...h.past, before].slice(-cap), future: [] };
}

export function undoStep(
  h: History, current: Snapshot, cap: number = HISTORY_CAP,
): { history: History; restore: Snapshot } | null {
  if (h.past.length === 0) return null;
  const restore = h.past[h.past.length - 1];
  return {
    history: { past: h.past.slice(0, -1), future: [...h.future, current].slice(-cap) },
    restore,
  };
}

export function redoStep(
  h: History, current: Snapshot, cap: number = HISTORY_CAP,
): { history: History; restore: Snapshot } | null {
  if (h.future.length === 0) return null;
  const restore = h.future[h.future.length - 1];
  return {
    history: { past: [...h.past, current].slice(-cap), future: h.future.slice(0, -1) },
    restore,
  };
}
