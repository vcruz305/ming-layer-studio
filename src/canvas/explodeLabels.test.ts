import { describe, expect, it } from 'vitest';
import { layoutLabelRows } from './explodeLabels';

const H = 26;
const GAP = 8;
const STEP = H + GAP;

function rows(ays: number[], top = 0, bottom = 1000) {
  const anchors = ays.map((ay, i) => ({ id: `l${i}`, ay }));
  const out = layoutLabelRows(anchors, { height: H, gap: GAP, top, bottom });
  return anchors.map((a) => out.get(a.id)!);
}

describe('layoutLabelRows', () => {
  it('centres a lone label on its anchor', () => {
    expect(rows([300])[0]).toBe(300 - H / 2);
  });

  it('never overlaps: rows are at least one step apart, in anchor order', () => {
    const ys = rows([100, 102, 104, 106, 108]);
    for (let i = 1; i < ys.length; i++) expect(ys[i] - ys[i - 1]).toBeGreaterThanOrEqual(STEP);
  });

  it('keeps anchor order even when anchors are given unsorted', () => {
    const anchors = [{ id: 'b', ay: 300 }, { id: 'a', ay: 100 }];
    const out = layoutLabelRows(anchors, { height: H, gap: GAP, top: 0, bottom: 1000 });
    expect(out.get('a')!).toBeLessThan(out.get('b')!);
  });

  it('stays inside [top, bottom] when the column has room', () => {
    const ys = rows([2, 3, 4, 500, 990, 995], 12, 600);
    expect(ys[0]).toBeGreaterThanOrEqual(12);
    expect(ys[ys.length - 1] + H).toBeLessThanOrEqual(600);
    for (let i = 1; i < ys.length; i++) expect(ys[i] - ys[i - 1]).toBeGreaterThanOrEqual(STEP);
  });

  it('is deterministic', () => {
    expect(rows([10, 20, 30])).toEqual(rows([10, 20, 30]));
  });
});
