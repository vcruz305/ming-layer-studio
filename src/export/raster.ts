// Raster renders: flattened PNG, single-layer PNG, and layer bake helpers (owner A5).
import type { Layer, StudioDoc, Transform } from '../types';
import { renderDocToCanvas } from '../canvas/render';
import { canvasToPngBlob, canvasToPngBytes } from './png';

export function isIdentityTransform(t: Transform): boolean {
  return t.x === 0 && t.y === 0 && t.scaleX === 1 && t.scaleY === 1 && t.rotation === 0;
}

/**
 * True when the stored RGBA raster is exactly what the app shows for this layer at its bounds:
 * raster mode, identity transform, no tint, and pixel size equal to bounds on integer offsets.
 */
export function isPristine(layer: Layer): boolean {
  const r = layer.raster;
  if (!r || layer.mode !== 'raster' || layer.tint || !isIdentityTransform(layer.transform)) return false;
  const b = layer.bounds;
  return r.width === b.w && r.height === b.h && Number.isInteger(b.x) && Number.isInteger(b.y);
}

/** Copy of the doc where layer `index` is forced visible (and opaque unless keepOpacity). */
export function withLayerForced(doc: StudioDoc, index: number, keepOpacity = false): StudioDoc {
  return {
    ...doc,
    layers: doc.layers.map((l, i) =>
      i === index ? { ...l, visible: true, ...(keepOpacity ? {} : { opacity: 1 }) } : l,
    ),
  };
}

export async function renderPngBytes(
  doc: StudioDoc,
  opts: { only?: string[]; scale?: number; background?: string | null } = {},
): Promise<Uint8Array> {
  const canvas = await renderDocToCanvas(doc, { background: null, ...opts });
  return canvasToPngBytes(canvas);
}

/** The whole document flattened to a transparent PNG at doc size. */
export async function exportFlattenedPng(doc: StudioDoc): Promise<Blob> {
  const canvas = await renderDocToCanvas(doc, { background: null });
  return canvasToPngBlob(canvas);
}

/** One layer rendered alone at full doc size, so its placement is preserved. Hidden layers are rendered anyway. */
export async function exportLayerPng(doc: StudioDoc, layerId: string): Promise<Blob> {
  const index = doc.layers.findIndex((l) => l.id === layerId);
  if (index < 0) throw new Error('No layer with id ' + layerId);
  const forced = withLayerForced(doc, index, true);
  const canvas = await renderDocToCanvas(forced, { only: [layerId], background: null });
  return canvasToPngBlob(canvas);
}

/** Layer as the app shows it at doc size, at identity transform placement x=y=0 and without layer opacity (the caller stores opacity separately). */
export async function bakeLayerPng(doc: StudioDoc, index: number): Promise<Uint8Array> {
  const layer = doc.layers[index];
  const forced = withLayerForced(doc, index);
  const canvas = await renderDocToCanvas(forced, { only: [layer.id], background: null });
  return canvasToPngBytes(canvas);
}
