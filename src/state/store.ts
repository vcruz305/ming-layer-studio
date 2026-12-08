// Editor store (owner A3). Implements StudioState from ./contract exactly; internal fields are
// prefixed with `_` and not part of the contract.
import { create } from 'zustand';
import type { Layer, StudioDoc } from '../types';
import { IDENTITY } from '../types';
import type { DraftBox, Job, Mode, StudioState, ViewState } from './contract';
import { EMPTY_HISTORY, recordEdit, redoStep, undoStep, type History, type Snapshot } from './history';
import { newLayerId } from './importers';
import { clampZoom, fitView, zoomAbout } from '../canvas/coords';
import { explodedFit } from '../canvas/geometry';
import { planeOf } from '../canvas/images';

export interface StudioInternals {
  _history: History;
  /** Layers at gesture start while a coalesced gesture is open; null otherwise. */
  _gesture: Snapshot | null;
  /** Last known viewport size, used to fit a doc on load. */
  _viewport: { w: number; h: number };
}

export type StudioStore = StudioState & StudioInternals;

const DEFAULT_VIEW: ViewState = { zoom: 1, panX: 0, panY: 0, exploded: 0, showSource: false };
const DEFAULT_VIEWPORT = { w: 1000, h: 700 };

const clamp01 = (v: number) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);

/** Keep layer ids unique; duplicates get a fresh id derived from their name. */
export function ensureUniqueIds(layers: Layer[]): Layer[] {
  const ids: string[] = [];
  let changed = false;
  const out = layers.map((l) => {
    if (l.id && !ids.includes(l.id)) {
      ids.push(l.id);
      return l;
    }
    changed = true;
    const id = newLayerId(l.name, ids);
    ids.push(id);
    return { ...l, id };
  });
  return changed ? out : layers;
}

export const useStudio = create<StudioStore>()((set, get) => {
  /** Apply a layer-list change. History is recorded unless suppressed or inside a gesture. */
  const edit = (next: Layer[], opts: { history?: boolean } = {}, extra: Partial<StudioStore> = {}) => {
    const s = get();
    if (!s.doc || next === s.doc.layers) {
      if (Object.keys(extra).length) set(extra);
      return;
    }
    const patch: Partial<StudioStore> = { ...extra, doc: { ...s.doc, layers: next } };
    if (opts.history !== false && s._gesture === null) {
      patch._history = recordEdit(s._history, s.doc.layers);
    }
    set(patch);
  };

  const beginGesture = () => {
    const s = get();
    if (s._gesture !== null || !s.doc) return;
    set({ _gesture: s.doc.layers });
  };

  const endGesture = () => {
    const s = get();
    if (s._gesture === null) return;
    const base = s._gesture;
    const patch: Partial<StudioStore> = { _gesture: null };
    if (s.doc && s.doc.layers !== base) patch._history = recordEdit(s._history, base);
    set(patch);
  };

  /** Camera for a doc: the whole doc when assembled, the projected exploded stack when exploded. */
  const fitTo = (doc: StudioDoc, vp: { w: number; h: number }, exploded: number) => {
    if (exploded > 0) {
      const fit = explodedFit(doc.layers.filter((l) => l.visible).map(planeOf), { w: doc.width, h: doc.height }, exploded, vp.w, vp.h);
      if (fit) return fit;
    }
    return fitView(doc.width, doc.height, vp.w, vp.h);
  };

  return {
    doc: null,
    selectedId: null,
    mode: 'generate' as Mode,
    view: { ...DEFAULT_VIEW },
    boxes: [] as DraftBox[],
    jobs: [] as Job[],
    _history: EMPTY_HISTORY,
    _gesture: null,
    _viewport: { ...DEFAULT_VIEWPORT },

    loadDoc(doc) {
      const next: StudioDoc = { ...doc, layers: ensureUniqueIds(doc.layers) };
      set({
        doc: next,
        selectedId: null,
        boxes: [],
        _history: EMPTY_HISTORY,
        _gesture: null,
        view: { ...get().view, ...fitTo(next, get()._viewport, 0), exploded: 0 },
      });
    },

    setMode(m) {
      set({ mode: m });
    },

    select(id) {
      const s = get();
      if (id !== null && !s.doc?.layers.some((l) => l.id === id)) {
        set({ selectedId: null });
        return;
      }
      set({ selectedId: id });
    },

    updateLayer(id, patch, opts) {
      const s = get();
      if (!s.doc) return;
      const idx = s.doc.layers.findIndex((l) => l.id === id);
      if (idx < 0) return;
      const old = s.doc.layers[idx];
      const next = s.doc.layers.slice();
      next[idx] = { ...old, ...patch, id: old.id };
      edit(next, opts);
    },

    addLayers(layers, opts) {
      const s = get();
      if (!s.doc || layers.length === 0) return;
      const base = s.doc.layers;
      const ids = base.map((l) => l.id);
      const added = layers.map((l) => {
        const id = !l.id || ids.includes(l.id) ? newLayerId(l.name, ids) : l.id;
        ids.push(id);
        return id === l.id ? l : { ...l, id };
      });
      const at = Math.min(base.length, Math.max(0, opts?.at ?? base.length));
      edit([...base.slice(0, at), ...added, ...base.slice(at)]);
    },

    removeLayer(id) {
      const s = get();
      if (!s.doc) return;
      const next = s.doc.layers.filter((l) => l.id !== id);
      if (next.length === s.doc.layers.length) return;
      edit(next, {}, { selectedId: s.selectedId === id ? null : s.selectedId });
    },

    duplicateLayer(id) {
      const s = get();
      if (!s.doc) return;
      const idx = s.doc.layers.findIndex((l) => l.id === id);
      if (idx < 0) return;
      const src = s.doc.layers[idx];
      const name = `${src.name} copy`;
      const newId = newLayerId(name, s.doc.layers.map((l) => l.id));
      const copy: Layer = { ...src, id: newId, name, bounds: { ...src.bounds }, transform: { ...src.transform } };
      const next = s.doc.layers.slice();
      next.splice(idx + 1, 0, copy);
      edit(next, {}, { selectedId: newId });
    },

    reorderLayer(fromIndex, toIndex) {
      const s = get();
      if (!s.doc) return;
      const n = s.doc.layers.length;
      if (fromIndex < 0 || fromIndex >= n) return;
      const to = Math.min(n - 1, Math.max(0, toIndex));
      if (to === fromIndex) return;
      const next = s.doc.layers.slice();
      const [item] = next.splice(fromIndex, 1);
      next.splice(to, 0, item);
      edit(next);
    },

    resetTransform(id) {
      get().updateLayer(id, { transform: { ...IDENTITY } });
    },

    undo() {
      endGesture();
      const s = get();
      if (!s.doc) return;
      const r = undoStep(s._history, s.doc.layers);
      if (!r) return;
      const selectedId = s.selectedId && r.restore.some((l) => l.id === s.selectedId) ? s.selectedId : null;
      set({ doc: { ...s.doc, layers: r.restore }, _history: r.history, selectedId });
    },

    redo() {
      endGesture();
      const s = get();
      if (!s.doc) return;
      const r = redoStep(s._history, s.doc.layers);
      if (!r) return;
      const selectedId = s.selectedId && r.restore.some((l) => l.id === s.selectedId) ? s.selectedId : null;
      set({ doc: { ...s.doc, layers: r.restore }, _history: r.history, selectedId });
    },

    canUndo() {
      return get()._history.past.length > 0;
    },

    canRedo() {
      return get()._history.future.length > 0;
    },

    beginGesture,
    endGesture,

    setView(patch) {
      const v = { ...get().view, ...patch };
      v.zoom = clampZoom(v.zoom);
      v.exploded = clamp01(v.exploded);
      set({ view: v });
    },

    fitToView(viewportW, viewportH) {
      const vp = { w: Math.max(1, viewportW), h: Math.max(1, viewportH) };
      const s = get();
      if (!s.doc) {
        set({ _viewport: vp });
        return;
      }
      set({ _viewport: vp, view: { ...s.view, ...fitTo(s.doc, vp, s.view.exploded) } });
    },

    setBoxes(boxes) {
      set({ boxes });
    },

    startJob(j) {
      set({ jobs: [...get().jobs.filter((x) => x.id !== j.id), { ...j, startedAt: Date.now() }] });
    },

    finishJob(id, patch) {
      set({
        jobs: get().jobs.map((j) => (j.id === id ? { ...j, ...patch, done: patch.done ?? true } : j)),
      });
    },
  };
});

/** Zoom about a viewport point; exported for toolbar buttons and tests. */
export function zoomStudioAbout(sx: number, sy: number, factor: number): void {
  const s = useStudio.getState();
  const z = zoomAbout(s.view, s.view.zoom * factor, sx, sy);
  s.setView(z);
}
