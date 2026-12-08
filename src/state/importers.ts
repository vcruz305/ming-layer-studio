// Document importers (owner A3). Contract: INTERFACES.md §A3.
import type {
  DecomposeResult, DecompositionMeta, DemoManifest, Layer, RasterData, StudioDoc,
} from '../types';
import { IDENTITY } from '../types';

/** Lower-case [a-z0-9-] slug; non-Latin names fall back to 'layer'. */
function slugify(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 48)
    .replace(/^-+|-+$/g, '');
}

/** Unique, stable layer id derived from a name; never collides with `existing`. */
export function newLayerId(name: string, existing: string[]): string {
  const base = slugify(name) || 'layer';
  const taken = new Set(existing);
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) {
    const candidate = `${base}-${n}`;
    if (!taken.has(candidate)) return candidate;
  }
}

/** "Name", then "Name (2)", "Name (3)", … when the name is already taken. */
export function dedupeName(name: string, taken: string[]): string {
  if (!taken.includes(name)) return name;
  for (let n = 2; ; n++) {
    const candidate = `${name} (${n})`;
    if (!taken.includes(candidate)) return candidate;
  }
}

/** Join a bundle base URL and a relative asset path (absolute URLs pass through unchanged). */
export function joinUrl(base: string, rel: string): string {
  if (/^[a-z][a-z0-9+.-]*:/i.test(rel)) return rel;
  const b = base.endsWith('/') ? base : `${base}/`;
  return b + rel.replace(/^\.\//, '').replace(/^\/+/, '');
}

function makeDocId(): string {
  return `doc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function nowIso(): string {
  return new Date().toISOString();
}

/** Decode the uploaded image for its natural size; the doc is the source only (no layers yet). */
export async function docFromImage(blob: Blob, name: string): Promise<StudioDoc> {
  let width = 0;
  let height = 0;
  try {
    const bmp = await createImageBitmap(blob);
    width = bmp.width;
    height = bmp.height;
    bmp.close?.();
  } catch (err) {
    throw new Error(`Could not decode image "${name}": ${err instanceof Error ? err.message : String(err)}`);
  }
  if (!(width > 0 && height > 0)) throw new Error(`Image "${name}" has no pixels`);
  const url = URL.createObjectURL(blob);
  return {
    id: makeDocId(),
    name,
    width,
    height,
    source: { url, blob, width, height, name },
    layers: [],
    meta: { createdAt: nowIso() },
  };
}

/**
 * Model output (BACK-to-FRONT, at working size) → layers at doc size. The raster keeps its real
 * pixel size and is scaled to the doc when drawn; the doc keeps the source size.
 */
export async function layersFromDecompose(
  r: DecomposeResult, doc: StudioDoc, meta: DecompositionMeta,
): Promise<{ layers: Layer[]; composite?: RasterData }> {
  const names: string[] = [];
  const ids: string[] = [];
  const layers: Layer[] = r.layers.map((src, i) => {
    const name = dedupeName(src.name?.trim() || `Layer ${i + 1}`, names);
    names.push(name);
    const id = newLayerId(name, ids);
    ids.push(id);
    const raster: RasterData = {
      url: URL.createObjectURL(src.image),
      blob: src.image,
      width: src.width,
      height: src.height,
    };
    return {
      id,
      name,
      kind: 'ming-layer',
      visible: true,
      locked: false,
      opacity: 1,
      bounds: { x: 0, y: 0, w: doc.width, h: doc.height },
      transform: { ...IDENTITY },
      mode: 'raster',
      raster,
      provenance: {
        model: meta.model,
        runtime: meta.runtime,
        workingSize: r.workingSize,
        modelIndex: src.modelIndex,
        prompt: r.requestPrompt || meta.prompt,
        seed: meta.seed,
        steps: meta.steps,
        cfg: meta.cfg,
        precomputed: meta.precomputed,
      },
    };
  });
  const composite = r.composite
    ? {
      url: URL.createObjectURL(r.composite.image),
      blob: r.composite.image,
      width: r.composite.width,
      height: r.composite.height,
    }
    : undefined;
  return { layers, composite };
}

/** Bundled, precomputed demo → doc. Relative paths are joined onto baseUrl. */
export async function docFromDemo(m: DemoManifest, baseUrl: string): Promise<StudioDoc> {
  const url = (rel: string) => joinUrl(baseUrl, rel);
  const names: string[] = [];
  const ids: string[] = [];
  const layers: Layer[] = m.layers.map((l) => {
    const name = dedupeName(l.name, names);
    names.push(name);
    const id = newLayerId(name, ids);
    ids.push(id);
    return {
      id,
      name,
      kind: 'demo',
      visible: true,
      locked: false,
      opacity: 1,
      bounds: { x: l.x, y: l.y, w: l.w, h: l.h },
      transform: { ...IDENTITY },
      mode: 'raster',
      raster: { url: url(l.file), width: l.w, height: l.h },
      provenance: {
        model: m.generation?.model ?? m.decomposition?.model,
        runtime: m.decomposition?.runtime,
        workingSize: m.decomposition?.workingSize,
        precomputed: true,
      },
    };
  });
  return {
    id: `demo-${m.id}`,
    name: m.title,
    width: m.width,
    height: m.height,
    source: { url: url(m.source), width: m.width, height: m.height, name: `${m.id}-source` },
    composite: m.composite ? { url: url(m.composite), width: m.width, height: m.height } : undefined,
    layers,
    meta: {
      createdAt: nowIso(),
      generation: m.generation ? { ...m.generation, precomputed: true } : undefined,
      decomposition: m.decomposition ? { ...m.decomposition, precomputed: true } : undefined,
      demo: true,
    },
  };
}
