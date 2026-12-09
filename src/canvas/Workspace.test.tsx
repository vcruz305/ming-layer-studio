import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Layer, StudioDoc } from '../types';
import { IDENTITY } from '../types';
import { EMPTY_HISTORY } from '../state/history';
import { useStudio } from '../state/store';
import { Workspace } from './Workspace';

function layer(id: string, extra: Partial<Layer> = {}): Layer {
  return {
    id, name: id, kind: 'upload', visible: true, locked: false, opacity: 1,
    bounds: { x: 10, y: 20, w: 100, h: 50 }, transform: { ...IDENTITY }, mode: 'raster',
    raster: { url: `img:${id}`, width: 100, height: 50 }, ...extra,
  };
}

const doc = (layers: Layer[]): StudioDoc => ({ id: 'ws', name: 'ws', width: 300, height: 200, layers, meta: { createdAt: 'x' } });

function setDoc(layers: Layer[], view: Partial<ReturnType<typeof useStudio.getState>['view']> = {}) {
  useStudio.setState({
    doc: doc(layers), selectedId: null, boxes: [], mode: 'generate',
    view: { zoom: 1, panX: 0, panY: 0, exploded: 0, showSource: false, ...view },
    _history: EMPTY_HISTORY, _gesture: null,
  });
}

/** Dispatch a pointer-type mouse event (jsdom has no PointerEvent; React reads clientX/Y/button). */
function ptr(el: Element, type: 'pointerdown' | 'pointermove' | 'pointerup', x: number, y: number, button = 0) {
  act(() => {
    el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button, buttons: 1 }));
  });
}

function viewport(container: HTMLElement): HTMLElement {
  return container.querySelector('[data-stage]')!.parentElement as HTMLElement;
}

const s = () => useStudio.getState();

beforeEach(() => {
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:x'), revokeObjectURL: vi.fn() }));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Workspace rendering', () => {
  it('renders one element per visible layer, back-to-front, and none for hidden layers', () => {
    setDoc([layer('back'), layer('hidden', { visible: false }), layer('front')]);
    const { container } = render(<Workspace />);
    const ids = [...container.querySelectorAll('[data-layer-id]')].map((el) => el.getAttribute('data-layer-id'));
    expect(ids).toEqual(['back', 'front']);
    const img = container.querySelector('[data-layer-id="front"] img') as HTMLImageElement;
    expect(img.getAttribute('src')).toBe('img:front');
  });

  it('shows the empty state without a doc', () => {
    useStudio.setState({ doc: null });
    const { getByText } = render(<Workspace />);
    expect(getByText('No document loaded')).toBeTruthy();
  });

  it('is a flat composite when assembled; the rig turns and cards step back in depth when exploded', async () => {
    setDoc([layer('a'), layer('b'), layer('c')], { exploded: 0 });
    const { container, rerender } = render(<Workspace />);
    const rig = container.querySelector('[data-rig]') as HTMLElement;
    const flat = container.querySelector('[data-layer-id="a"]') as HTMLElement;
    expect(rig.style.transform).toBe('none');
    expect(flat.style.transform).toBe('none');
    expect((flat.querySelector('[data-outline]') as HTMLElement).style.opacity).toBe('0');

    act(() => s().setView({ exploded: 0.75 }));
    rerender(<Workspace />);
    // The displayed amount eases toward the store value; wait for it to settle on 0.75.
    await waitFor(() => expect(rig.style.transform).toMatch(/rotateY\(-22\.5/), { timeout: 4000 });
    expect(rig.style.transform).toMatch(/rotateX\(-7\.5/);
    const depths = ['a', 'b', 'c'].map((id) => {
      const el = container.querySelector(`[data-layer-id="${id}"]`) as HTMLElement;
      return Number(/translateZ\((-?[\d.]+)px\)/.exec(el.style.transform)![1]);
    });
    expect(depths[0]).toBeLessThan(depths[1]);
    expect(depths[1]).toBeLessThan(depths[2]);
    expect(Math.abs(depths[0] + depths[2])).toBeLessThan(0.02);
    expect(Number((container.querySelector('[data-layer-id="a"] [data-outline]') as HTMLElement).style.opacity)).toBeCloseTo(0.75, 2);
  });

  it('names each card in a tooltip and clicking a card selects it', () => {
    setDoc([layer('a'), layer('b')], { exploded: 1 });
    const { container } = render(<Workspace />);
    const card = container.querySelector('[data-layer-id="b"]') as HTMLElement;
    expect(card.getAttribute('title')).toBe('b');
    ptr(card, 'pointerdown', 5, 5);
    ptr(card, 'pointerup', 5, 5);
    expect(s().selectedId).toBe('b');
    expect(container.querySelector('[data-layer-id="b"]')!.hasAttribute('data-selected')).toBe(true);
    expect(container.querySelector('[data-layer-id="a"]')!.hasAttribute('data-selected')).toBe(false);
  });

  it('shows the original source as a backdrop (not a layer) for a source-only doc, with a chip', () => {
    useStudio.setState({
      doc: { ...doc([]), source: { url: 'img:source', width: 300, height: 200, name: 's' } },
      selectedId: null, boxes: [], mode: 'generate',
      view: { zoom: 1, panX: 0, panY: 0, exploded: 0, showSource: false }, _history: EMPTY_HISTORY, _gesture: null,
    });
    const { container } = render(<Workspace />);
    const backdrop = container.querySelector('[data-source-backdrop]') as HTMLImageElement;
    expect(backdrop.getAttribute('src')).toBe('img:source');
    expect(container.querySelector('[data-layer-id]')).toBeNull();
    expect(container.querySelector('[data-source-chip]')?.textContent).toContain('not a layer');
  });

  it('never draws the source backdrop in exploded mode when the doc has layers', () => {
    const src = { url: 'img:source', width: 300, height: 200, name: 's' };
    useStudio.setState({
      doc: { ...doc([layer('a'), layer('b')]), source: src },
      selectedId: null, boxes: [], mode: 'decompose',
      view: { zoom: 1, panX: 0, panY: 0, exploded: 1, showSource: false }, _history: EMPTY_HISTORY, _gesture: null,
    });
    const { container } = render(<Workspace />);
    expect(container.querySelector('[data-layer-card]')).not.toBeNull();
    // No flat duplicate of the picture behind the cards, and no chip claiming a source backdrop.
    expect(container.querySelector('[data-source-backdrop]')).toBeNull();
    expect(container.querySelector('[data-source-chip]')).toBeNull();
  });

  it('hides the source backdrop in exploded mode even when every layer is hidden', () => {
    const src = { url: 'img:source', width: 300, height: 200, name: 's' };
    useStudio.setState({
      doc: { ...doc([layer('a', { visible: false })]), source: src },
      selectedId: null, boxes: [], mode: 'decompose',
      view: { zoom: 1, panX: 0, panY: 0, exploded: 1, showSource: false }, _history: EMPTY_HISTORY, _gesture: null,
    });
    const { container } = render(<Workspace />);
    expect(container.querySelector('[data-source-backdrop]')).toBeNull();
  });

  it('draws the source backdrop in the flat view only while no layer is visible', () => {
    const src = { url: 'img:source', width: 300, height: 200, name: 's' };
    useStudio.setState({
      doc: { ...doc([layer('a')]), source: src },
      selectedId: null, boxes: [], mode: 'decompose',
      view: { zoom: 1, panX: 0, panY: 0, exploded: 0, showSource: false }, _history: EMPTY_HISTORY, _gesture: null,
    });
    const { container, rerender } = render(<Workspace />);
    // Visible layers replace the backdrop in the flat view.
    expect(container.querySelector('[data-source-backdrop]')).toBeNull();
    expect(container.querySelector('[data-source-chip]')).toBeNull();
    // Hide the last layer: the backdrop (and its chip) come back for the source-only look.
    act(() => s().updateLayer('a', { visible: false }));
    rerender(<Workspace />);
    expect(container.querySelector('[data-source-backdrop]')).not.toBeNull();
    expect(container.querySelector('[data-source-chip]')?.textContent).toContain('not a layer');
  });

  it('has no zoom HUD by default (the status bar owns zoom); showHud brings it back', () => {
    setDoc([layer('a')]);
    const { queryByLabelText, rerender } = render(<Workspace />);
    expect(queryByLabelText('Zoom in')).toBeNull();
    rerender(<Workspace showHud />);
    expect(queryByLabelText('Zoom in')).not.toBeNull();
  });

  it('shows the source wipe only in the 2D view with showSource on', () => {
    setDoc([layer('a')], { showSource: true });
    const doc0 = doc([layer('a')]);
    useStudio.setState({ doc: { ...doc0, source: { url: 'img:source', width: 300, height: 200, name: 's' } } });
    const { container, rerender } = render(<Workspace />);
    expect(container.querySelector('[data-wipe]')).not.toBeNull();
    act(() => s().setView({ exploded: 0.5 }));
    rerender(<Workspace />);
    expect(container.querySelector('[data-wipe]')).toBeNull();
  });
});

describe('Workspace selection frame', () => {
  it('draws the frame around the layer bounds when the mask has not loaded (fallback path)', () => {
    // When peekContentFraction returns undefined (mask still loading), the frame uses the bounds.
    const l = layer('a', { bounds: { x: 10, y: 20, w: 100, h: 50 } });
    useStudio.setState({
      doc: doc([l]), selectedId: 'a', boxes: [], mode: 'generate',
      view: { zoom: 1, panX: 0, panY: 0, exploded: 0, showSource: false }, _history: EMPTY_HISTORY, _gesture: null,
    });
    const { container } = render(<Workspace />);
    const handles = [...container.querySelectorAll('[data-handle]')];
    expect(handles).toHaveLength(5); // 4 corners + 1 rotate
    // The frame should be at the bounds, not a content rect.
    const se = handles.find((h) => h.getAttribute('data-handle') === 'se');
    expect(Number(se!.getAttribute('cx'))).toBeCloseTo(110, 1); // bounds.x + bounds.w
    expect(Number(se!.getAttribute('cy'))).toBeCloseTo(70, 1); // bounds.y + bounds.h
  });
});

describe('Workspace interaction', () => {
  it('click selects the topmost layer under the pointer, and empty space clears the selection and pans', () => {
    setDoc([layer('back', { bounds: { x: 0, y: 0, w: 200, h: 200 } }), layer('front')]);
    const { container } = render(<Workspace />);
    const vp = viewport(container);
    ptr(vp, 'pointerdown', 50, 30);
    ptr(vp, 'pointerup', 50, 30);
    expect(s().selectedId).toBe('front');
    expect(s().canUndo()).toBe(false);

    ptr(vp, 'pointerdown', 250, 180);
    expect(s().selectedId).toBeNull();
    ptr(vp, 'pointermove', 270, 190);
    ptr(vp, 'pointerup', 270, 190);
    expect(s().view.panX).toBe(20);
    expect(s().view.panY).toBe(10);
  });

  it('dragging a layer is one undo step and the live edits do not touch history', () => {
    setDoc([layer('a')]);
    const { container } = render(<Workspace />);
    const vp = viewport(container);
    ptr(vp, 'pointerdown', 50, 30);
    for (let k = 1; k <= 5; k++) ptr(vp, 'pointermove', 50 + k * 6, 30 + k * 4);
    ptr(vp, 'pointerup', 80, 50);
    const t = s().doc!.layers[0].transform;
    expect(t.x).toBe(30);
    expect(t.y).toBe(20);
    expect(s()._history.past).toHaveLength(1);
    act(() => s().undo());
    expect(s().doc!.layers[0].transform).toEqual(IDENTITY);
  });

  it('locked layers are not picked, so a click passes through to the layer below', () => {
    setDoc([layer('below'), layer('top', { locked: true })]);
    const { container } = render(<Workspace />);
    ptr(viewport(container), 'pointerdown', 50, 30);
    expect(s().selectedId).toBe('below');
    ptr(viewport(container), 'pointerup', 50, 30);
  });

  it('a zero-distance click does not create an undo step', () => {
    setDoc([layer('a')]);
    const { container } = render(<Workspace />);
    ptr(viewport(container), 'pointerdown', 50, 30);
    ptr(viewport(container), 'pointerup', 50, 30);
    expect(s().canUndo()).toBe(false);
  });

  it('in the exploded view a click on a plane selects it via DOM hit-testing', () => {
    setDoc([layer('a'), layer('b')], { exploded: 0.5 });
    const { container } = render(<Workspace />);
    const plane = container.querySelector('[data-layer-id="a"]')!;
    ptr(plane as Element, 'pointerdown', 5, 5);
    ptr(plane as Element, 'pointerup', 5, 5);
    expect(s().selectedId).toBe('a');
  });
});

describe('Decompose box tool', () => {
  it('draws a box in doc px, writes it to the store, and deletes it from its chip', () => {
    setDoc([layer('a')]);
    s().setMode('decompose');
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({
      left: 0, top: 0, width: 300, height: 200, right: 300, bottom: 200, x: 0, y: 0, toJSON: () => ({}),
    } as DOMRect);
    const { container, getByLabelText } = render(<Workspace />);
    const tool = container.querySelector('[data-boxtool]') as HTMLElement;
    expect(tool).not.toBeNull();
    ptr(tool, 'pointerdown', 100, 50);
    ptr(tool, 'pointermove', 160, 120);
    ptr(tool, 'pointerup', 200, 150);
    expect(s().boxes).toHaveLength(1);
    expect(s().boxes[0].rect).toEqual({ x: 100, y: 50, w: 100, h: 100 });
    expect(s().boxes[0].order).toBe(0);

    fireEvent.click(getByLabelText('Delete box'));
    expect(s().boxes).toHaveLength(0);
  });

  it('ignores a click that is too small to be a box', () => {
    setDoc([layer('a')]);
    s().setMode('decompose');
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({
      left: 0, top: 0, width: 300, height: 200, right: 300, bottom: 200, x: 0, y: 0, toJSON: () => ({}),
    } as DOMRect);
    const { container } = render(<Workspace />);
    const tool = container.querySelector('[data-boxtool]') as HTMLElement;
    ptr(tool, 'pointerdown', 10, 10);
    ptr(tool, 'pointerup', 11, 11);
    expect(s().boxes).toHaveLength(0);
  });
});
