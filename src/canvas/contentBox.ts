// Content bounding box of a raster layer, from its alpha channel (owner E1). Pure: no DOM, so it
// is unit-tested directly. Ming layers carry low-level alpha residue across the whole canvas, so
// the box is found on a coarse grid: a grid cell counts only when enough of its pixels are
// opaque (alpha >= threshold), and an isolated cell with no opaque neighbour is dropped as a
// speck. The result is a fraction of the raster (0..1), so it is independent of the raster size.

export interface ContentFraction { x0: number; y0: number; x1: number; y1: number }

/** Alpha at or above this counts as content. Residue below it (typically 1..31) is ignored. */
export const CONTENT_ALPHA = 32;
/** A box covering at least this share of the raster is treated as the full layer. */
export const CONTENT_FULL_COVER = 0.8;
/** Largest grid side (cells). Cell size is ceil(max side / GRID). */
const CONTENT_GRID = 192;
/** A cell needs this share of its pixels opaque (min 1 pixel), so sparse dithering never counts. */
const CELL_FILL = 0.15;
/** An isolated cell (no opaque neighbour) is kept only when it is this many times the cell minimum. */
const SPECK_FACTOR = 4;

export interface ContentOpts {
  threshold?: number;
  grid?: number;
  fullCover?: number;
}

/**
 * Fractional bounding box of the opaque content of an alpha grid (row-major, w × h), or null when
 * nothing is opaque enough. A box covering `fullCover` of the raster or more returns the full raster.
 */
export function alphaContentFraction(
  alpha: ArrayLike<number>, w: number, h: number, opts: ContentOpts = {},
): ContentFraction | null {
  if (!(w > 0 && h > 0) || alpha.length < w * h) return null;
  const threshold = opts.threshold ?? CONTENT_ALPHA;
  const B = Math.max(1, Math.ceil(Math.max(w, h) / (opts.grid ?? CONTENT_GRID)));
  const gw = Math.ceil(w / B);
  const gh = Math.ceil(h / B);
  const counts = new Uint32Array(gw * gh);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    const grow = Math.floor(y / B) * gw;
    for (let x = 0; x < w; x++) {
      if (alpha[row + x] >= threshold) counts[grow + Math.floor(x / B)]++;
    }
  }
  const minCount = Math.max(1, Math.ceil(CELL_FILL * B * B));
  const strong = SPECK_FACTOR * minCount;
  const on = new Uint8Array(gw * gh);
  for (let i = 0; i < on.length; i++) on[i] = counts[i] >= minCount ? 1 : 0;

  // Drop isolated, weak cells: a speck has no opaque neighbour and is not a substantial blob.
  // Neighbour links are tested against the un-pruned grid, so a speck never props up another one.
  let minGx = Infinity;
  let minGy = Infinity;
  let maxGx = -1;
  let maxGy = -1;
  for (let gy = 0; gy < gh; gy++) {
    for (let gx = 0; gx < gw; gx++) {
      const i = gy * gw + gx;
      if (!on[i]) continue;
      if (counts[i] < strong) {
        let linked = false;
        for (let dy = -1; dy <= 1 && !linked; dy++) {
          for (let dx = -1; dx <= 1 && !linked; dx++) {
            if (dx === 0 && dy === 0) continue;
            const nx = gx + dx;
            const ny = gy + dy;
            if (nx >= 0 && ny >= 0 && nx < gw && ny < gh && on[ny * gw + nx]) linked = true;
          }
        }
        if (!linked) {
          continue;
        }
      }
      minGx = Math.min(minGx, gx);
      minGy = Math.min(minGy, gy);
      maxGx = Math.max(maxGx, gx);
      maxGy = Math.max(maxGy, gy);
    }
  }
  if (maxGx < 0) return null;
  const x0 = minGx * B;
  const y0 = minGy * B;
  const x1 = Math.min(w, (maxGx + 1) * B);
  const y1 = Math.min(h, (maxGy + 1) * B);
  const fullCover = opts.fullCover ?? CONTENT_FULL_COVER;
  if ((x1 - x0) * (y1 - y0) >= fullCover * w * h) return { x0: 0, y0: 0, x1: 1, y1: 1 };
  return { x0: x0 / w, y0: y0 / h, x1: x1 / w, y1: y1 / h };
}
