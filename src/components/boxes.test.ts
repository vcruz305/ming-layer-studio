import { describe, expect, it } from 'vitest';
import type { DraftBox } from '../state/contract';
import { moveBox, nextBoxName, normalizeOrders, removeBox, renameBox } from './boxes';

const box = (id: string, order: number): DraftBox => ({ id, name: `Object ${id}`, rect: { x: 0, y: 0, w: 10, h: 10 }, order });

describe('box order helpers', () => {
  it('normalizes orders to 0..n-1 sorted by order', () => {
    const out = normalizeOrders([box('c', 7), box('a', 2), box('b', 5)]);
    expect(out.map((b) => [b.id, b.order])).toEqual([['a', 0], ['b', 1], ['c', 2]]);
  });

  it('moves a box toward the front and back', () => {
    const boxes = [box('a', 0), box('b', 1), box('c', 2)];
    expect(moveBox(boxes, 'b', -1).map((b) => b.id)).toEqual(['b', 'a', 'c']);
    expect(moveBox(boxes, 'b', 1).map((b) => b.id)).toEqual(['a', 'c', 'b']);
  });

  it('ignores moves past the edges', () => {
    const boxes = [box('a', 0), box('b', 1)];
    expect(moveBox(boxes, 'a', -1).map((b) => b.id)).toEqual(['a', 'b']);
    expect(moveBox(boxes, 'b', 1).map((b) => b.id)).toEqual(['a', 'b']);
  });

  it('removes, renames and names boxes uniquely', () => {
    const boxes = [box('a', 0), box('b', 1)];
    expect(removeBox(boxes, 'a').map((b) => [b.id, b.order])).toEqual([['b', 0]]);
    expect(renameBox(boxes, 'b', 'Hat')[1].name).toBe('Hat');
    expect(nextBoxName([{ ...box('a', 0), name: 'Object 3' }])).toBe('Object 2');
  });
});
