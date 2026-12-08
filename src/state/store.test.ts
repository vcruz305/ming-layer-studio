import { beforeEach, describe, expect, it } from 'vitest';
import type { Layer, StudioDoc } from '../types';
import { IDENTITY } from '../types';
import { EMPTY_HISTORY, HISTORY_CAP, recordEdit, redoStep, undoStep } from './history';
import { useStudio } from './store';

function layer(id: string, extra: Partial<Layer> = {}): Layer {
  return {
    id, name: id, kind: 'upload', visible: true, locked: false, opacity: 1,
    bounds: { x: 0, y: 0, w: 100, h: 100 }, transform: { ...IDENTITY }, mode: 'raster',
    raster: { url: `blob:${id}`, width: 100, height: 100 }, ...extra,
  };
}

function doc(layers: Layer[], w = 400, h = 300): StudioDoc {
  return { id: 'd1', name: 'doc', width: w, height: h, layers, meta: { createdAt: '2026-01-01T00:00:00Z' } };
}

const s = () => useStudio.getState();
const ids = () => s().doc!.layers.map((l) => l.id);

beforeEach(() => {
  useStudio.setState({
    doc: null, selectedId: null, boxes: [], jobs: [], mode: 'generate',
    view: { zoom: 1, panX: 0, panY: 0, exploded: 0, showSource: false },
    _history: EMPTY_HISTORY, _gesture: null, _viewport: { w: 1000, h: 700 },
  });
});

describe('loadDoc', () => {
  it('replaces the doc, clears history and selection, and fits the view', () => {
    s().loadDoc(doc([layer('a')]));
    s().updateLayer('a', { opacity: 0.5 });
    expect(s().canUndo()).toBe(true);
    s().select('a');
    s().loadDoc(doc([layer('b')], 400, 300));
    expect(s().canUndo()).toBe(false);
    expect(s().selectedId).toBeNull();
    expect(ids()).toEqual(['b']);
    // 400x300 into 1000x700 with 32px padding: min((936/400),(636/300)) = 2.12
    expect(s().view.zoom).toBeCloseTo(2.12, 2);
    expect(s().view.panX).toBeCloseTo((1000 - 400 * s().view.zoom) / 2, 6);
  });

  it('keeps layer ids unique when the incoming doc has duplicates', () => {
    s().loadDoc(doc([layer('a'), layer('a', { name: 'a' })]));
    const got = ids();
    expect(new Set(got).size).toBe(2);
    expect(got[0]).toBe('a');
  });

  it('uses the last known viewport when fitting', () => {
    s().fitToView(500, 500);
    s().loadDoc(doc([layer('a')], 100, 100));
    // min((500-64)/100,(500-64)/100) = 4.36
    expect(s().view.zoom).toBeCloseTo(4.36, 2);
  });
});

describe('layer list edits', () => {
  beforeEach(() => s().loadDoc(doc([layer('a'), layer('b'), layer('c')])));

  it('addLayers appends by default and inserts at an index', () => {
    s().addLayers([layer('d')]);
    expect(ids()).toEqual(['a', 'b', 'c', 'd']);
    s().addLayers([layer('e')], { at: 1 });
    expect(ids()).toEqual(['a', 'e', 'b', 'c', 'd']);
  });

  it('addLayers reassigns colliding ids', () => {
    s().addLayers([layer('a', { name: 'a' })]);
    const got = ids();
    expect(got.filter((x) => x === 'a')).toHaveLength(1);
    expect(new Set(got).size).toBe(4);
    expect(got[3]).toMatch(/^a-\d+$/);
  });

  it('removeLayer drops the layer and clears a selection that pointed at it', () => {
    s().select('b');
    s().removeLayer('b');
    expect(ids()).toEqual(['a', 'c']);
    expect(s().selectedId).toBeNull();
  });

  it('duplicateLayer inserts a copy above the original, gives it a new id, and selects it', () => {
    s().duplicateLayer('a');
    const got = ids();
    expect(got[1]).not.toBe('a');
    expect(got[0]).toBe('a');
    expect(s().doc!.layers[1].name).toBe('a copy');
    expect(s().selectedId).toBe(got[1]);
    // Raster is shared by reference, not copied.
    expect(s().doc!.layers[1].raster).toBe(s().doc!.layers[0].raster);
  });

  it('reorderLayer moves a layer and ignores out-of-range input', () => {
    s().reorderLayer(0, 2);
    expect(ids()).toEqual(['b', 'c', 'a']);
    s().reorderLayer(5, 0);
    expect(ids()).toEqual(['b', 'c', 'a']);
    s().reorderLayer(0, 99); // target clamps to the last index
    expect(ids()).toEqual(['c', 'a', 'b']);
  });

  it('updateLayer keeps the id, leaves other layers referentially unchanged', () => {
    const before = s().doc!.layers;
    s().updateLayer('b', { id: 'hacked', name: 'Bee' });
    const after = s().doc!.layers;
    expect(after[1].id).toBe('b');
    expect(after[1].name).toBe('Bee');
    expect(after[0]).toBe(before[0]);
    expect(after[2]).toBe(before[2]);
  });

  it('resetTransform restores identity and is undoable', () => {
    s().updateLayer('a', { transform: { x: 9, y: 9, scaleX: 2, scaleY: 2, rotation: 45 } });
    s().resetTransform('a');
    expect(s().doc!.layers[0].transform).toEqual(IDENTITY);
    s().undo();
    expect(s().doc!.layers[0].transform.rotation).toBe(45);
  });
});

describe('undo / redo', () => {
  beforeEach(() => s().loadDoc(doc([layer('a'), layer('b')])));

  it('undo and redo walk a layer edit back and forth', () => {
    s().updateLayer('a', { opacity: 0.4 });
    s().updateLayer('a', { opacity: 0.2 });
    expect(s().canRedo()).toBe(false);
    s().undo();
    expect(s().doc!.layers[0].opacity).toBe(0.4);
    s().undo();
    expect(s().doc!.layers[0].opacity).toBe(1);
    expect(s().canUndo()).toBe(false);
    s().redo();
    expect(s().doc!.layers[0].opacity).toBe(0.4);
    s().redo();
    expect(s().doc!.layers[0].opacity).toBe(0.2);
    expect(s().canRedo()).toBe(false);
  });

  it('a new edit clears the redo stack', () => {
    s().updateLayer('a', { opacity: 0.4 });
    s().undo();
    expect(s().canRedo()).toBe(true);
    s().updateLayer('a', { opacity: 0.7 });
    expect(s().canRedo()).toBe(false);
  });

  it('structural and list edits are undoable', () => {
    s().removeLayer('a');
    s().reorderLayer(0, 1);
    s().addLayers([layer('z')]);
    s().undo();
    s().undo();
    s().undo();
    expect(ids()).toEqual(['a', 'b']);
  });

  it('history:false edits are not recorded', () => {
    s().updateLayer('a', { opacity: 0.1 }, { history: false });
    expect(s().canUndo()).toBe(false);
    expect(s().doc!.layers[0].opacity).toBe(0.1);
  });

  it('undo restores the selection only if the selected layer still exists', () => {
    s().select('a');
    s().updateLayer('a', { opacity: 0.5 });
    s().removeLayer('a');
    s().undo();
    expect(s().selectedId).toBeNull();
    s().select('b');
    s().undo();
    expect(s().selectedId).toBe('b');
  });

  it('undo and redo are no-ops with empty stacks and without a doc', () => {
    s().undo();
    s().redo();
    expect(ids()).toEqual(['a', 'b']);
    useStudio.setState({ doc: null });
    expect(() => s().undo()).not.toThrow();
  });

  it('shares unchanged layer objects and rasters across snapshots (no Blob copies)', () => {
    const blobLayer = layer('blobbed', { raster: { url: 'blob:x', blob: new Blob(['x']), width: 1, height: 1 } });
    s().addLayers([blobLayer]);
    const rasterBefore = s().doc!.layers[2].raster;
    s().updateLayer('a', { opacity: 0.3 });
    expect(s().doc!.layers[2]).toBe(blobLayer);
    expect(s().doc!.layers[2].raster).toBe(rasterBefore);
  });

  it('caps the history at 100 steps', () => {
    for (let i = 0; i < HISTORY_CAP + 50; i++) s().updateLayer('a', { opacity: (i % 10) / 10 + 0.01 });
    expect(s()._history.past.length).toBe(HISTORY_CAP);
    let steps = 0;
    while (s().canUndo()) {
      s().undo();
      steps++;
    }
    expect(steps).toBe(HISTORY_CAP);
  });
});

describe('gesture coalescing', () => {
  beforeEach(() => s().loadDoc(doc([layer('a'), layer('b')])));

  it('a drag of many live edits is one undo step', () => {
    s().beginGesture();
    for (let x = 1; x <= 20; x++) s().updateLayer('a', { transform: { ...IDENTITY, x } }, { history: false });
    s().endGesture();
    expect(s()._history.past).toHaveLength(1);
    expect(s().doc!.layers[0].transform.x).toBe(20);
    s().undo();
    expect(s().doc!.layers[0].transform.x).toBe(0);
    expect(s().canUndo()).toBe(false);
    s().redo();
    expect(s().doc!.layers[0].transform.x).toBe(20);
  });

  it('a gesture with a history:true edit still yields a single step', () => {
    s().beginGesture();
    s().updateLayer('a', { opacity: 0.5 }, { history: false });
    s().updateLayer('b', { opacity: 0.5 });
    s().endGesture();
    expect(s()._history.past).toHaveLength(1);
    s().undo();
    expect(s().doc!.layers.map((l) => l.opacity)).toEqual([1, 1]);
  });

  it('an empty gesture records nothing', () => {
    s().beginGesture();
    s().endGesture();
    expect(s().canUndo()).toBe(false);
  });

  it('nested begin is ignored and endGesture without begin is a no-op', () => {
    s().endGesture();
    s().beginGesture();
    s().beginGesture();
    s().updateLayer('a', { opacity: 0.2 }, { history: false });
    s().endGesture();
    expect(s()._history.past).toHaveLength(1);
  });

  it('undo while a gesture is open ends it first', () => {
    s().updateLayer('a', { opacity: 0.9 });
    s().beginGesture();
    s().updateLayer('a', { opacity: 0.1 }, { history: false });
    s().undo();
    expect(s().doc!.layers[0].opacity).toBe(0.9);
    expect(s()._gesture).toBeNull();
  });
});

describe('view, viewport, boxes and jobs', () => {
  it('setView clamps zoom and exploded and merges other fields', () => {
    s().setView({ zoom: 1e6, showSource: true });
    expect(s().view.zoom).toBeLessThanOrEqual(32);
    expect(s().view.showSource).toBe(true);
    s().setView({ exploded: 3 });
    expect(s().view.exploded).toBe(1);
    s().setView({ exploded: -1 });
    expect(s().view.exploded).toBe(0);
    s().setView({ zoom: Number.NaN });
    expect(s().view.zoom).toBe(1);
  });

  it('fitToView centres the loaded doc and records the viewport', () => {
    s().loadDoc(doc([layer('a')], 800, 400));
    s().fitToView(1000, 500);
    // min((1000-64)/800, (500-64)/400) = min(1.17, 1.09)
    expect(s().view.zoom).toBeCloseTo(1.09, 2);
    expect(s()._viewport).toEqual({ w: 1000, h: 500 });
    expect(s().view.panY).toBeCloseTo((500 - 400 * s().view.zoom) / 2, 6);
  });

  it('setMode, setBoxes and select(null)', () => {
    s().setMode('decompose');
    expect(s().mode).toBe('decompose');
    s().setBoxes([{ id: 'b1', name: 'x', rect: { x: 1, y: 2, w: 3, h: 4 }, order: 0 }]);
    expect(s().boxes).toHaveLength(1);
    s().select(null);
    expect(s().selectedId).toBeNull();
  });

  it('select ignores unknown ids', () => {
    s().loadDoc(doc([layer('a')]));
    s().select('nope');
    expect(s().selectedId).toBeNull();
  });

  it('startJob / finishJob track progress and completion', () => {
    s().startJob({ id: 'j1', kind: 'decompose', label: 'Decompose' });
    expect(s().jobs[0].done).toBeUndefined();
    s().finishJob('j1', { progress: 1, ms: 12 });
    expect(s().jobs[0]).toMatchObject({ done: true, ms: 12, progress: 1, label: 'Decompose' });
    s().startJob({ id: 'j1', kind: 'export', label: 'Again' });
    expect(s().jobs.filter((j) => j.id === 'j1')).toHaveLength(1);
    s().finishJob('missing', { done: true });
    expect(s().jobs).toHaveLength(1);
  });
});

describe('history helpers', () => {
  const A = [layer('a')];
  const B = [layer('b')];
  const C = [layer('c')];

  it('recordEdit caps and clears the future', () => {
    let h = recordEdit(EMPTY_HISTORY, A);
    h = { ...h, future: [B] };
    h = recordEdit(h, B, 2);
    expect(h.future).toEqual([]);
    h = recordEdit(h, C, 2);
    expect(h.past).toEqual([B, C]);
  });

  it('undoStep / redoStep move snapshots between stacks', () => {
    const h = recordEdit(EMPTY_HISTORY, A);
    const u = undoStep(h, B)!;
    expect(u.restore).toBe(A);
    expect(u.history.future).toEqual([B]);
    const r = redoStep(u.history, A)!;
    expect(r.restore).toBe(B);
    expect(r.history.past).toEqual([A]);
    expect(undoStep(EMPTY_HISTORY, A)).toBeNull();
    expect(redoStep(EMPTY_HISTORY, A)).toBeNull();
  });
});
