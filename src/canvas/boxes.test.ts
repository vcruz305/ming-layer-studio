import { describe, expect, it } from 'vitest';
import type { DraftBox } from '../state/contract';
import {
  addBoxOnTop, moveRect, normalizeRect, removeBox, renumber, resizeRect, MIN_BOX_PX, newBoxId,
} from './boxes';

const box = (id: string, order: number, x = 0): DraftBox => ({ id, name: id, rect: { x, y: 0, w: 10, h: 10 }, order });

describe('box geometry', () => {
  it('normalizes a drag in any direction and clamps to the doc', () => {
    expect(normalizeRect({ x: 30, y: 40 }, { x: 10, y: 5 }, 100, 100)).toEqual({ x: 10, y: 5, w: 20, h: 35 });
    expect(normalizeRect({ x: -5, y: 50 }, { x: 150, y: 120 }, 100, 100)).toEqual({ x: 0, y: 50, w: 100, h: 50 });
  });

  it('moves a box but never past the document edge', () => {
    const r = { x: 10, y: 10, w: 30, h: 20 };
    expect(moveRect(r, 5, 5, 100, 100)).toEqual({ x: 15, y: 15, w: 30, h: 20 });
    expect(moveRect(r, 500, -500, 100, 100)).toEqual({ x: 70, y: 0, w: 30, h: 20 });
  });

  it('resizes from each handle family and respects the minimum size', () => {
    const r = { x: 20, y: 20, w: 40, h: 40 };
    expect(resizeRect(r, 'se', { x: 80, y: 90 }, 100, 100)).toEqual({ x: 20, y: 20, w: 60, h: 70 });
    expect(resizeRect(r, 'nw', { x: 10, y: 5 }, 100, 100)).toEqual({ x: 10, y: 5, w: 50, h: 55 });
    expect(resizeRect(r, 'e', { x: 21, y: 0 }, 100, 100).w).toBe(MIN_BOX_PX);
    expect(resizeRect(r, 'e', { x: 400, y: 0 }, 100, 100).x + resizeRect(r, 'e', { x: 400, y: 0 }, 100, 100).w).toBe(100);
    expect(resizeRect(r, 'n', { x: 0, y: 500 }, 100, 100).h).toBe(MIN_BOX_PX);
  });

  it('a new box goes to the front (order 0) and pushes the others back', () => {
    const out = addBoxOnTop([box('a', 0), box('b', 1)], box('c', 9));
    expect(out.map((b) => [b.id, b.order])).toEqual([['c', 0], ['a', 1], ['b', 2]]);
  });

  it('removing a box renumbers orders to 0..n-1 without reordering the rest', () => {
    const out = removeBox([box('a', 0), box('b', 1), box('c', 2)], 'b');
    expect(out.map((b) => [b.id, b.order])).toEqual([['a', 0], ['c', 1]]);
  });

  it('renumber fixes gaps and keeps input order for ties', () => {
    const out = renumber([box('x', 5), box('y', 5), box('z', 1)]);
    expect(out.map((b) => [b.id, b.order])).toEqual([['z', 0], ['x', 1], ['y', 2]]);
  });

  it('generates distinct ids', () => {
    expect(new Set([newBoxId(), newBoxId(), newBoxId()]).size).toBe(3);
  });
});
