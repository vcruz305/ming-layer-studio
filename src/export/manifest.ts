// manifest.json builder: explicit allow-list only, never spreads document objects (owner A5).
import type { Layer, StudioDoc, Transform, Rect, GenerationMeta, DecompositionMeta, LayerProvenance } from '../types';
import { APP_NAME, APP_VERSION, finite } from './names';

export interface LayerFiles { raster?: string; vector?: string }

function rect(r: Rect) {
  return { x: finite(r.x, 0), y: finite(r.y, 0), w: finite(r.w, 0), h: finite(r.h, 0) };
}

function transform(t: Transform) {
  return {
    x: finite(t.x, 0), y: finite(t.y, 0), scaleX: finite(t.scaleX, 1), scaleY: finite(t.scaleY, 1),
    rotation: finite(t.rotation, 0),
  };
}

function provenance(p: LayerProvenance | undefined) {
  if (!p) return null;
  return {
    model: p.model ?? null,
    runtime: p.runtime ?? null,
    workingSize: p.workingSize ? [finite(p.workingSize[0], 0), finite(p.workingSize[1], 0)] : null,
    modelIndex: p.modelIndex ?? null,
    prompt: p.prompt ?? null,
    seed: p.seed ?? null,
    steps: p.steps ?? null,
    cfg: p.cfg ?? null,
    precomputed: p.precomputed ?? null,
  };
}

function primitiveParams(params: Record<string, number | string | boolean>): Record<string, number | string | boolean> {
  const out: Record<string, number | string | boolean> = {};
  for (const [k, v] of Object.entries(params)) {
    if (typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean') out[k] = v;
  }
  return out;
}

function layerEntry(l: Layer, index: number, files: LayerFiles) {
  return {
    index,
    id: l.id,
    name: l.name,
    kind: l.kind,
    mode: l.mode,
    visible: !!l.visible,
    locked: !!l.locked,
    opacity: finite(l.opacity, 1),
    bounds: rect(l.bounds),
    transform: transform(l.transform),
    tint: typeof l.tint === 'string' ? l.tint : null,
    files: { raster: files.raster ?? null, vector: files.vector ?? null },
    vector: l.vector
      ? {
          preset: l.vector.preset,
          pathCount: finite(l.vector.pathCount, 0),
          bytes: finite(l.vector.bytes, 0),
          params: primitiveParams(l.vector.params ?? {}),
          ms: finite(l.vector.ms, 0),
        }
      : null,
    text: l.text
      ? {
          text: l.text.text, fontFamily: l.text.fontFamily, fontSize: finite(l.text.fontSize, 0),
          fontWeight: finite(l.text.fontWeight, 400), color: l.text.color, align: l.text.align,
          letterSpacing: finite(l.text.letterSpacing, 0),
        }
      : null,
    provenance: provenance(l.provenance),
  };
}

function generation(g: GenerationMeta | undefined) {
  if (!g) return null;
  return {
    model: g.model, prompt: g.prompt, width: finite(g.width, 0), height: finite(g.height, 0),
    seed: g.seed ?? null, steps: g.steps ?? null, cfg: g.cfg ?? null, ms: g.ms ?? null,
    precomputed: g.precomputed ?? null,
  };
}

function decomposition(d: DecompositionMeta | undefined) {
  if (!d) return null;
  return {
    model: d.model, runtime: d.runtime, mode: d.mode, prompt: d.prompt,
    workingSize: [finite(d.workingSize[0], 0), finite(d.workingSize[1], 0)], ms: finite(d.ms, 0),
    seed: d.seed ?? null, steps: d.steps ?? null, cfg: d.cfg ?? null, bucket: d.bucket ?? null,
    precomputed: d.precomputed ?? null,
  };
}

/** `doc` must already be scrubbed of free text; `files[i]` aligns with `doc.layers[i]` (back-to-front). */
export function buildManifest(doc: StudioDoc, files: LayerFiles[], createdAt: Date): Record<string, unknown> {
  return {
    app: APP_NAME,
    version: APP_VERSION,
    createdAt: createdAt.toISOString(),
    doc: { width: finite(doc.width, 0), height: finite(doc.height, 0), name: doc.name },
    layers: doc.layers.map((l, i) => layerEntry(l, i, files[i] ?? {})),
    generation: generation(doc.meta.generation),
    decomposition: decomposition(doc.meta.decomposition),
  };
}
