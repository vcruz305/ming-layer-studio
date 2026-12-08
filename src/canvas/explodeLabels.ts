// Callout rows for the exploded view (owner A3). Labels sit in one column to the right of the stack;
// each row is pulled towards its plane's anchor, then pushed apart so no two rows overlap.

export interface LabelAnchor { id: string; ay: number }

export interface LabelRowOpts {
  /** Label box height (screen px). */
  height: number;
  /** Vertical gap between label boxes (screen px). */
  gap: number;
  /** Top and bottom limits of the column (screen px). */
  top: number;
  bottom: number;
}

/**
 * Top y (screen px) of each label row. Rows follow their anchors' vertical order, never overlap,
 * and stay inside [top, bottom] whenever the column is tall enough to hold them.
 */
export function layoutLabelRows(anchors: LabelAnchor[], opts: LabelRowOpts): Map<string, number> {
  const { height: h, gap, top, bottom } = opts;
  const step = h + gap;
  const sorted = anchors.slice().sort((a, b) => a.ay - b.ay);
  const n = sorted.length;
  const ys = sorted.map((a) => a.ay - h / 2);
  for (let i = 1; i < n; i++) ys[i] = Math.max(ys[i], ys[i - 1] + step);
  if (n > 0 && ys[n - 1] + h > bottom) {
    ys[n - 1] = bottom - h;
    for (let i = n - 2; i >= 0; i--) ys[i] = Math.min(ys[i], ys[i + 1] - step);
  }
  if (n > 0 && ys[0] < top) ys[0] = top;
  for (let i = 1; i < n; i++) ys[i] = Math.max(ys[i], ys[i - 1] + step);
  const out = new Map<string, number>();
  sorted.forEach((a, i) => out.set(a.id, ys[i]));
  return out;
}
