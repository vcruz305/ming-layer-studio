// Aspect presets -> width/height multiples of 16 (model requirement).

export type AspectId = '1:1' | '4:3' | '3:4' | '16:9' | '9:16';

export const ASPECTS: readonly { id: AspectId; label: string; w: number; h: number }[] = [
  { id: '1:1', label: 'Square', w: 1, h: 1 },
  { id: '4:3', label: 'Landscape 4:3', w: 4, h: 3 },
  { id: '3:4', label: 'Portrait 3:4', w: 3, h: 4 },
  { id: '16:9', label: 'Wide 16:9', w: 16, h: 9 },
  { id: '9:16', label: 'Tall 9:16', w: 9, h: 16 },
];

/** Long-edge resolutions. 1024 is the default; 2048 is the maximum. */
export const LONG_EDGE_OPTIONS: readonly number[] = [512, 768, 1024, 1536, 2048];
export const MIN_SIDE = 256;
export const MAX_SIDE = 2048;

export function roundTo16(n: number): number {
  return Math.max(16, Math.round(n / 16) * 16);
}

/** Width/height for an aspect preset whose LONG edge is `longEdge` (clamped to 256..2048, multiples of 16). */
export function sizeForAspect(aspect: AspectId, longEdge: number): { width: number; height: number } {
  const a = ASPECTS.find((x) => x.id === aspect) ?? ASPECTS[0];
  const long = Math.min(MAX_SIDE, Math.max(MIN_SIDE, Number.isFinite(longEdge) ? longEdge : 1024));
  const ratio = Math.min(a.w, a.h) / Math.max(a.w, a.h);
  const longSide = roundTo16(long);
  const shortSide = roundTo16(long * ratio);
  return a.w >= a.h ? { width: longSide, height: shortSide } : { width: shortSide, height: longSide };
}
