// Ming Layer bbox grammar. Sources (Ming-Image repo on the Spark, read-only research):
//  - README.md L316-335: "Decompose this image into 6 layers ..." example, xyxy 0-999 on a "1000x1000 scale".
//  - phase2 scripts/make_crops.py L37-42 (norm: round(999*v/(W-1)) on inclusive pixel edges, clamped 0..999)
//    and L53-61 (bbox_prompt: exact line format, trailing newline, background line last).
// Numbers use the make_crops mapping (the pipeline that produced working layers). The README's
// "1000x1000 scale" wording is kept verbatim in the prompt text; the difference is <0.1% of the frame.
import type { BBoxTarget, Rect } from '../types';

const clampInt = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(v)));

/** Map one half-open doc-px span edge pair to a non-degenerate 0..999 pair (x1 < x2, both in range). */
function fixDegenerate(a: number, b: number): [number, number] {
  if (b > a) return [a, b];
  return a < 999 ? [a, a + 1] : [998, 999];
}

/**
 * Doc px rect (x, y, w, h; half-open) -> Ming normalized [x1, y1, x2, y2] integers in 0..999.
 * Uses inclusive pixel edges (x .. x+w-1) mapped with round(999*v/(W-1)), as make_crops.py does for a
 * full-frame crop. Out-of-canvas coordinates are clamped.
 */
export function toNormalizedBox(rect: Rect, docW: number, docH: number): [number, number, number, number] {
  if (!(docW > 0) || !(docH > 0)) throw new Error('Document size must be positive to normalize a box');
  const axis = (v: number, extent: number) => (extent <= 1 ? 0 : clampInt((999 * v) / (extent - 1), 0, 999));
  let x1 = axis(rect.x, docW);
  let y1 = axis(rect.y, docH);
  let x2 = axis(rect.x + rect.w - 1, docW);
  let y2 = axis(rect.y + rect.h - 1, docH);
  [x1, x2] = fixDegenerate(x1, x2);
  [y1, y2] = fixDegenerate(y1, y2);
  return [x1, y1, x2, y2];
}

function validBox(box: [number, number, number, number], name: string): [number, number, number, number] {
  const ok =
    box.length === 4 &&
    box.every((v) => Number.isInteger(v) && v >= 0 && v <= 999) &&
    box[2] > box[0] &&
    box[3] > box[1];
  if (!ok) throw new Error(`Box for "${name}" must be 4 integers 0..999 in xyxy order with x2 > x1 and y2 > y1`);
  return box;
}

function cleanName(name: string): string {
  const s = name.replace(/\s+/g, ' ').trim().slice(0, 120) || 'Foreground element';
  return /[.!?]$/.test(s) ? s : `${s}.`;
}

/**
 * The documented bbox prompt (README L326-334; make_crops.py bbox_prompt). Targets are sorted by
 * `order` (0 = front-most), so Layer 1 is the front-most target and the final line is the background.
 */
export function buildBBoxPrompt(targets: BBoxTarget[]): string {
  if (targets.length < 1 || targets.length > 9) {
    throw new Error('bbox decomposition needs 1-9 target boxes (the background makes at most 10 layers)');
  }
  const ordered = [...targets].sort((a, b) => a.order - b.order);
  const n = ordered.length + 1;
  const lines = [
    `Decompose this image into ${n} layers with the following specifications:`,
    '',
    `Number of layers: ${n}`,
  ];
  ordered.forEach((t, i) => {
    const [x1, y1, x2, y2] = validBox(t.box, t.name);
    lines.push(
      `Layer ${i + 1}: The foreground element at bbox [${x1}, ${y1}, ${x2}, ${y2}] ` +
        `(normalized 0-999 coordinates on a 1000x1000 scale, xyxy); target: ${cleanName(t.name)}`,
    );
  });
  lines.push(`Layer ${n}: The remaining background.`);
  return lines.join('\n') + '\n';
}
