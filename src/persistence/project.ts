// .mlsproj project files: save and load (owner A5).
// Layout: project.json + rasters/*.{png,jpg,webp,bin} + vectors/layer-NNNN.markup
import type {
  DecompositionMeta, GenerationMeta, Layer, LayerKind, LayerProvenance, RasterData, RenderMode,
  StudioDoc, TextData, Transform, VectorData, VectorPreset, Vec2,
} from '../types';
import { ArchiveBuilder } from '../export/archive';
import { collectSecrets } from '../export/guard';
import { APP_NAME, pad } from '../export/names';
import { blobBytes, blobOf, cleanRasterBytes, extForMime, rasterBytes, sniffMime } from '../export/png';
import { sanitizeSvgMarkup } from '../export/sanitize';
import { PROJECT_LIMITS, readArchiveSafe, type ReadLimits, ArchiveReadError } from './read';

export const PROJECT_FORMAT = 'mls-project';
export const PROJECT_VERSION = 1;

const LAYER_KINDS: LayerKind[] = ['ming-layer', 'upload', 'generated', 'text', 'demo'];
const RENDER_MODES: RenderMode[] = ['raster', 'vector', 'text'];
const PRESETS: VectorPreset[] = ['logo', 'flat', 'pixel', 'detailed', 'photo'];
const ALIGNS: TextData['align'][] = ['left', 'center', 'right'];
const RASTER_MIMES = ['image/png', 'image/jpeg', 'image/webp', 'application/octet-stream'] as const;
const MAX_LAYERS = 1000;
const MAX_DIM = 16384;

const RASTER_FILE_RE = /^rasters\/(source|composite|layer-\d{4,})\.(png|jpg|webp|bin)$/;
const VECTOR_FILE_RE = /^vectors\/layer-\d{4,}\.markup$/;

export function isProjectEntry(name: string): boolean {
  return name === 'project.json' || RASTER_FILE_RE.test(name) || VECTOR_FILE_RE.test(name);
}

class ProjectError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ProjectError';
  }
}

function fail(message: string): never {
  throw new ProjectError(message);
}

type Obj = Record<string, unknown>;

function vObj(v: unknown, what: string): Obj {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) fail(what + ' must be an object');
  return v as Obj;
}
function vStr(v: unknown, what: string, max = 2000): string {
  if (typeof v !== 'string' || v.length > max) fail(what + ' must be a string');
  return v;
}
function vNum(v: unknown, what: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) fail(what + ' must be a finite number');
  return v;
}
function vInt(v: unknown, what: string, min: number, max: number): number {
  const n = vNum(v, what);
  if (!Number.isInteger(n) || n < min || n > max) fail(what + ' out of range');
  return n;
}
function vBool(v: unknown, what: string): boolean {
  if (typeof v !== 'boolean') fail(what + ' must be a boolean');
  return v;
}
function vEnum<T extends string>(v: unknown, list: readonly T[], what: string): T {
  if (typeof v !== 'string' || !(list as readonly string[]).includes(v)) fail(what + ' has an unsupported value');
  return v as T;
}
function vArr(v: unknown, what: string, max: number): unknown[] {
  if (!Array.isArray(v) || v.length > max) fail(what + ' must be an array of at most ' + max);
  return v;
}
function vRect(v: unknown, what: string) {
  const o = vObj(v, what);
  return { x: vNum(o.x, what + '.x'), y: vNum(o.y, what + '.y'), w: vNum(o.w, what + '.w'), h: vNum(o.h, what + '.h') };
}
function vTransform(v: unknown, what: string): Transform {
  const o = vObj(v, what);
  return {
    x: vNum(o.x, what + '.x'), y: vNum(o.y, what + '.y'),
    scaleX: vNum(o.scaleX, what + '.scaleX'), scaleY: vNum(o.scaleY, what + '.scaleY'),
    rotation: vNum(o.rotation, what + '.rotation'),
  };
}
function vVec2(v: unknown, what: string): Vec2 {
  const a = vArr(v, what, 2);
  if (a.length !== 2) fail(what + ' must be [x, y]');
  return [vNum(a[0], what), vNum(a[1], what)];
}
function vParams(v: unknown, what: string): Record<string, number | string | boolean> {
  const o = vObj(v, what);
  const out: Record<string, number | string | boolean> = {};
  for (const [k, val] of Object.entries(o)) {
    if (typeof val === 'number' || typeof val === 'string' || typeof val === 'boolean') out[k] = val;
    else fail(what + '.' + k + ' must be a primitive');
  }
  return out;
}

/** Copies only keys that are present, so undefined fields stay absent and round-trips compare equal. */
function pick(src: object, keys: readonly string[]): Obj {
  const out: Obj = {};
  const s = src as Obj;
  for (const k of keys) if (s[k] !== undefined) out[k] = s[k];
  return out;
}

const PROVENANCE_KEYS = ['model', 'runtime', 'workingSize', 'modelIndex', 'prompt', 'seed', 'steps', 'cfg', 'precomputed'] as const;
const TEXT_KEYS = ['text', 'fontFamily', 'fontSize', 'fontWeight', 'color', 'align', 'letterSpacing'] as const;
const GENERATION_KEYS = ['model', 'prompt', 'width', 'height', 'seed', 'steps', 'cfg', 'ms', 'precomputed'] as const;
const DECOMPOSITION_KEYS = [
  'model', 'runtime', 'mode', 'prompt', 'workingSize', 'ms', 'seed', 'steps', 'cfg', 'bucket', 'precomputed',
] as const;

interface RasterRef { file: string; mime: string; width: number; height: number }

/** Saves a .mlsproj. Only allow-listed fields are written; object URLs and endpoint settings never are. */
export async function saveProject(doc: StudioDoc): Promise<Blob> {
  const secrets = collectSecrets();
  const ar = new ArchiveBuilder();

  const storeRaster = async (stem: string, r: { blob?: Blob; url?: string; width: number; height: number }): Promise<RasterRef> => {
    const bytes = cleanRasterBytes(await rasterBytes(r));
    const mime = sniffMime(bytes) ?? 'application/octet-stream';
    const file = 'rasters/' + stem + extForMime(mime);
    ar.add(file, bytes, true);
    return { file, mime, width: r.width, height: r.height };
  };

  const layers: Obj[] = [];
  for (let i = 0; i < doc.layers.length; i++) {
    const l: Layer = doc.layers[i];
    const stem = 'layer-' + pad(i, 4);
    const entry: Obj = {
      id: l.id,
      name: l.name,
      kind: l.kind,
      visible: l.visible,
      locked: l.locked,
      opacity: l.opacity,
      bounds: pick(l.bounds, ['x', 'y', 'w', 'h']),
      transform: pick(l.transform, ['x', 'y', 'scaleX', 'scaleY', 'rotation']),
      mode: l.mode,
    };
    if (l.tint !== undefined) entry.tint = l.tint;
    if (l.raster) entry.raster = await storeRaster(stem, l.raster);
    if (l.vector) {
      const file = 'vectors/' + stem + '.markup';
      ar.addText(file, l.vector.markup);
      entry.vector = {
        ...pick(l.vector, ['preset', 'pathCount', 'bytes', 'params', 'ms']),
        file,
      };
    }
    if (l.text) entry.text = pick(l.text, TEXT_KEYS);
    if (l.provenance) {
      const p = pick(l.provenance, PROVENANCE_KEYS);
      entry.provenance = p;
    }
    layers.push(entry);
  }

  const d: Obj = {
    id: doc.id,
    name: doc.name,
    width: doc.width,
    height: doc.height,
    layers,
    meta: {
      createdAt: doc.meta.createdAt,
      ...(doc.meta.demo !== undefined ? { demo: doc.meta.demo } : {}),
      ...(doc.meta.generation ? { generation: pick(doc.meta.generation, GENERATION_KEYS) } : {}),
      ...(doc.meta.decomposition ? { decomposition: pick(doc.meta.decomposition, DECOMPOSITION_KEYS) } : {}),
    },
  };
  if (doc.source) d.source = { name: doc.source.name, ...(await storeRaster('source', doc.source)) };
  if (doc.composite) d.composite = await storeRaster('composite', doc.composite);

  const root = {
    format: PROJECT_FORMAT,
    version: PROJECT_VERSION,
    app: APP_NAME,
    savedAt: new Date().toISOString(),
    doc: d,
  };
  ar.addText('project.json', JSON.stringify(root, null, 2) + '\n');

  // Project files carry user text, so only configured endpoint/key values are forbidden here (see GuardOptions).
  const bytes = await ar.build({ strict: false, secrets });
  return new Blob([bytes as BlobPart], { type: 'application/zip' });
}

export async function loadProject(file: Blob): Promise<StudioDoc> {
  return loadProjectWithLimits(file, PROJECT_LIMITS);
}

/** Exposed for tests and for callers that want tighter caps. */
export async function loadProjectWithLimits(file: Blob, limits: ReadLimits): Promise<StudioDoc> {
  const bytes = await blobBytes(file);
  let entries: Map<string, Uint8Array>;
  try {
    entries = readArchiveSafe(bytes, isProjectEntry, limits);
  } catch (err) {
    if (err instanceof ArchiveReadError) throw new ProjectError(err.message);
    throw err;
  }

  const json = entries.get('project.json');
  if (!json) fail('project.json is missing');
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(json));
  } catch {
    fail('project.json is not valid JSON');
  }
  const root = vObj(parsed, 'project');
  if (root.format !== PROJECT_FORMAT) fail('Not a Ming Layer Studio project');
  if (root.version !== PROJECT_VERSION) fail('Unsupported project version: ' + String(root.version));

  const d = vObj(root.doc, 'doc');
  const usedFiles = new Set<string>();

  const readRaster = (v: unknown, what: string, expectStem: RegExp): RasterData => {
    const r = vObj(v, what);
    const path = vStr(r.file, what + '.file', 200);
    if (!expectStem.test(path) || !RASTER_FILE_RE.test(path)) fail(what + ' points at an invalid file');
    if (usedFiles.has(path)) fail('Raster file referenced twice: ' + path);
    usedFiles.add(path);
    const data = entries.get(path);
    if (!data) fail(what + ' file is missing from the project');
    const mime = vEnum(r.mime, RASTER_MIMES, what + '.mime');
    return {
      blob: blobOf(data, mime),
      url: '',
      width: vInt(r.width, what + '.width', 1, MAX_DIM),
      height: vInt(r.height, what + '.height', 1, MAX_DIM),
    };
  };

  const readVectorMarkup = (v: unknown, what: string): { data: Obj; markup: string } => {
    const o = vObj(v, what);
    const path = vStr(o.file, what + '.file', 200);
    if (!VECTOR_FILE_RE.test(path)) fail(what + ' points at an invalid file');
    if (usedFiles.has(path)) fail('Vector file referenced twice: ' + path);
    usedFiles.add(path);
    const data = entries.get(path);
    if (!data) fail(what + ' file is missing from the project');
    const raw = new TextDecoder('utf-8').decode(data);
    return { data: o, markup: sanitizeSvgMarkup(raw) };
  };

  const rawLayers = vArr(d.layers, 'layers', MAX_LAYERS);
  const ids = new Set<string>();
  const layers: Layer[] = rawLayers.map((raw, i) => {
    const what = 'layers[' + i + ']';
    const o = vObj(raw, what);
    const id = vStr(o.id, what + '.id', 128);
    if (id.length === 0 || ids.has(id)) fail('Duplicate or empty layer id: ' + id);
    ids.add(id);
    const stem = 'layer-' + pad(i, 4);

    const layer: Layer = {
      id,
      name: vStr(o.name, what + '.name', 500),
      kind: vEnum(o.kind, LAYER_KINDS, what + '.kind'),
      visible: vBool(o.visible, what + '.visible'),
      locked: vBool(o.locked, what + '.locked'),
      opacity: vNum(o.opacity, what + '.opacity'),
      bounds: vRect(o.bounds, what + '.bounds'),
      transform: vTransform(o.transform, what + '.transform'),
      mode: vEnum(o.mode, RENDER_MODES, what + '.mode'),
    };
    if (layer.opacity < 0 || layer.opacity > 1) fail(what + '.opacity out of range');
    if (o.tint !== undefined) {
      if (o.tint !== null && typeof o.tint !== 'string') fail(what + '.tint must be a string or null');
      layer.tint = o.tint as string | null;
    }
    if (o.raster !== undefined) {
      layer.raster = readRaster(o.raster, what + '.raster', new RegExp('^rasters/' + stem + '\\.'));
    }
    if (o.vector !== undefined) {
      const { data, markup } = readVectorMarkup(o.vector, what + '.vector');
      const vec: VectorData = {
        markup,
        pathCount: vInt(data.pathCount, what + '.vector.pathCount', 0, 1e9),
        bytes: vNum(data.bytes, what + '.vector.bytes'),
        preset: vEnum(data.preset, PRESETS, what + '.vector.preset'),
        params: vParams(data.params ?? {}, what + '.vector.params'),
        ms: vNum(data.ms, what + '.vector.ms'),
      };
      layer.vector = vec;
    }
    if (o.text !== undefined) {
      const t = vObj(o.text, what + '.text');
      layer.text = {
        text: vStr(t.text, what + '.text.text', 100000),
        fontFamily: vStr(t.fontFamily, what + '.text.fontFamily', 200),
        fontSize: vNum(t.fontSize, what + '.text.fontSize'),
        fontWeight: vNum(t.fontWeight, what + '.text.fontWeight'),
        color: vStr(t.color, what + '.text.color', 50),
        align: vEnum(t.align, ALIGNS, what + '.text.align'),
        letterSpacing: vNum(t.letterSpacing, what + '.text.letterSpacing'),
      };
    }
    if (o.provenance !== undefined) layer.provenance = readProvenance(o.provenance, what + '.provenance');
    return layer;
  });

  const meta = vObj(d.meta, 'meta');
  const out: StudioDoc = {
    id: vStr(d.id, 'doc.id', 128),
    name: vStr(d.name, 'doc.name', 500),
    width: vInt(d.width, 'doc.width', 1, MAX_DIM),
    height: vInt(d.height, 'doc.height', 1, MAX_DIM),
    layers,
    meta: {
      createdAt: vStr(meta.createdAt, 'meta.createdAt', 64),
      ...(meta.demo !== undefined ? { demo: vBool(meta.demo, 'meta.demo') } : {}),
      ...(meta.generation !== undefined ? { generation: readGeneration(meta.generation) } : {}),
      ...(meta.decomposition !== undefined ? { decomposition: readDecomposition(meta.decomposition) } : {}),
    },
  };
  if (d.source !== undefined) {
    const s = vObj(d.source, 'doc.source');
    out.source = { ...readRaster(s, 'doc.source', /^rasters\/source\./), name: vStr(s.name, 'doc.source.name', 500) };
  }
  if (d.composite !== undefined) out.composite = readRaster(d.composite, 'doc.composite', /^rasters\/composite\./);

  // Object URLs are created only after the whole document has validated.
  const withUrl = <T extends RasterData>(r: T): T => ({ ...r, url: URL.createObjectURL(r.blob as Blob) });
  for (const l of out.layers) {
    if (l.raster) l.raster = withUrl(l.raster);
  }
  if (out.source) out.source = withUrl(out.source);
  if (out.composite) out.composite = withUrl(out.composite);
  return out;
}

function readProvenance(v: unknown, what: string): LayerProvenance {
  const o = vObj(v, what);
  const p: LayerProvenance = {};
  if (o.model !== undefined) p.model = vStr(o.model, what + '.model', 300);
  if (o.runtime !== undefined) p.runtime = vStr(o.runtime, what + '.runtime', 300);
  if (o.workingSize !== undefined) p.workingSize = vVec2(o.workingSize, what + '.workingSize');
  if (o.modelIndex !== undefined) p.modelIndex = vNum(o.modelIndex, what + '.modelIndex');
  if (o.prompt !== undefined) p.prompt = vStr(o.prompt, what + '.prompt', 20000);
  if (o.seed !== undefined) p.seed = vNum(o.seed, what + '.seed');
  if (o.steps !== undefined) p.steps = vNum(o.steps, what + '.steps');
  if (o.cfg !== undefined) p.cfg = vNum(o.cfg, what + '.cfg');
  if (o.precomputed !== undefined) p.precomputed = vBool(o.precomputed, what + '.precomputed');
  return p;
}

function readGeneration(v: unknown): GenerationMeta {
  const o = vObj(v, 'meta.generation');
  const g: GenerationMeta = {
    model: vStr(o.model, 'generation.model', 300),
    prompt: vStr(o.prompt, 'generation.prompt', 20000),
    width: vNum(o.width, 'generation.width'),
    height: vNum(o.height, 'generation.height'),
  };
  if (o.seed !== undefined) g.seed = vNum(o.seed, 'generation.seed');
  if (o.steps !== undefined) g.steps = vNum(o.steps, 'generation.steps');
  if (o.cfg !== undefined) g.cfg = vNum(o.cfg, 'generation.cfg');
  if (o.ms !== undefined) g.ms = vNum(o.ms, 'generation.ms');
  if (o.precomputed !== undefined) g.precomputed = vBool(o.precomputed, 'generation.precomputed');
  return g;
}

function readDecomposition(v: unknown): DecompositionMeta {
  const o = vObj(v, 'meta.decomposition');
  const modes = ['auto', 'semantic', 'rig', 'bbox'] as const;
  const d: DecompositionMeta = {
    model: vStr(o.model, 'decomposition.model', 300),
    runtime: vStr(o.runtime, 'decomposition.runtime', 300),
    mode: vEnum(o.mode, modes, 'decomposition.mode'),
    prompt: vStr(o.prompt, 'decomposition.prompt', 20000),
    workingSize: vVec2(o.workingSize, 'decomposition.workingSize'),
    ms: vNum(o.ms, 'decomposition.ms'),
  };
  if (o.seed !== undefined) d.seed = vNum(o.seed, 'decomposition.seed');
  if (o.steps !== undefined) d.steps = vNum(o.steps, 'decomposition.steps');
  if (o.cfg !== undefined) d.cfg = vNum(o.cfg, 'decomposition.cfg');
  if (o.bucket !== undefined) d.bucket = vNum(o.bucket, 'decomposition.bucket');
  if (o.precomputed !== undefined) d.precomputed = vBool(o.precomputed, 'decomposition.precomputed');
  return d;
}

