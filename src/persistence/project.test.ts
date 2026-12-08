import { describe, it, expect, vi, beforeEach } from 'vitest';
import { zipSync, strToU8, unzipSync } from 'fflate';
import type { StudioDoc, Layer } from '../types';
import { saveProject, loadProject, loadProjectWithLimits } from './project';
import { makeDoc, makeLayer, makePng, readAll, tEXt } from '../export/testing/fixtures';

const connState = vi.hoisted(() => ({
  design: { apiKey: 'sk-live-SECRET-VALUE', baseUrl: 'http://10.0.0.5:8091/v1', protocol: 'vllm-omni', timeoutMs: 1000 },
  layer: { apiKey: undefined as string | undefined, baseUrl: 'http://10.0.0.6:8092/v1', protocol: 'vllm-omni', timeoutMs: 1000 },
}));

vi.mock('../state/connection', () => ({
  useConnection: { getState: () => connState },
}));

// Sanitizer stand-in: removes <script> blocks so the re-sanitize-on-load path is observable.
vi.mock('../export/sanitize', () => ({
  sanitizeSvgMarkup: vi.fn((m: string) => m.replace(/<script[\s\S]*?<\/script>/gi, '')),
}));

const VECTOR = {
  markup: '<path d="M0 0L4 0L4 4Z" fill="#111"/>',
  pathCount: 1, bytes: 30, preset: 'logo' as const, params: { tolerance: 1.5, smooth: true, note: 'x' }, ms: 12,
};

function richDoc(): StudioDoc {
  return makeDoc({
    id: 'doc-rich',
    name: 'Rich project',
    composite: { url: 'blob:c', blob: new Blob([makePng(8, 8) as BlobPart], { type: 'image/png' }), width: 8, height: 8 },
    layers: [
      makeLayer('bg', 'Background', {
        provenance: { model: 'inclusionAI/Ming-Image-0.2-Design-Layer', runtime: 'ming-bridge 0.1', modelIndex: 0, workingSize: [512, 512], prompt: 'bg', seed: 3, precomputed: false },
      }),
      makeLayer('hair', 'Hair', {
        opacity: 0.6, locked: true, tint: '#00aaff',
        transform: { x: 2, y: -1, scaleX: 1.5, scaleY: 1, rotation: 15 },
        bounds: { x: 1, y: 1, w: 4, h: 4 },
      }),
      makeLayer('vec', 'Badge', { mode: 'vector', vector: VECTOR, visible: false }),
      makeLayer('title', 'Title', {
        kind: 'text', mode: 'text', raster: undefined,
        text: { text: 'Hello, https://example.com', fontFamily: 'Inter', fontSize: 24, fontWeight: 700, color: '#222222', align: 'center', letterSpacing: 1.5 },
      }),
    ],
    meta: {
      createdAt: '2026-12-02T10:00:00.000Z',
      generation: { model: 'inclusionAI/Ming-Image-0.2-Design-Layer', prompt: 'a poster', width: 512, height: 512, seed: 9, steps: 20, cfg: 4, ms: 4000 },
      decomposition: { model: 'm', runtime: 'ming-bridge 0.1', mode: 'bbox', prompt: 'p', workingSize: [512, 512], ms: 800, bucket: 512 },
    },
  });
}

beforeEach(() => {
  connState.layer.apiKey = undefined;
  URL.createObjectURL = vi.fn((b: Blob) => 'blob:mls/' + b.size + '-' + Math.random().toString(36).slice(2)) as typeof URL.createObjectURL;
  URL.revokeObjectURL = vi.fn();
});

async function rasterBytes(l: Layer | undefined): Promise<Uint8Array | null> {
  if (!l?.raster?.blob) return null;
  return readAll(l.raster.blob);
}

describe('project save and load', () => {
  it('round-trips ids, order, transforms, text, vector data, provenance and meta', async () => {
    const doc = richDoc();
    const blob = await saveProject(doc);
    const back = await loadProject(blob);

    expect(back.id).toBe(doc.id);
    expect(back.name).toBe(doc.name);
    expect(back.width).toBe(doc.width);
    expect(back.height).toBe(doc.height);
    expect(back.layers.map((l) => l.id)).toEqual(['bg', 'hair', 'vec', 'title']);
    expect(back.meta).toEqual(doc.meta);

    for (let i = 0; i < doc.layers.length; i++) {
      const a = doc.layers[i];
      const b = back.layers[i];
      const { raster: ra, ...restA } = a;
      const { raster: rb, ...restB } = b;
      expect(restB).toEqual(restA);
      if (ra) {
        expect(rb?.width).toBe(ra.width);
        expect(rb?.height).toBe(ra.height);
        expect(rb?.url).toMatch(/^blob:/);
        expect(Array.from((await rasterBytes(b)) ?? [])).toEqual(Array.from((await rasterBytes(a)) ?? []));
      } else {
        expect(rb).toBeUndefined();
      }
    }

    expect(back.source?.name).toBe('photo.png');
    expect(Array.from((await readAll(back.source!.blob!)))).toEqual(Array.from(await readAll(doc.source!.blob!)));
    expect(back.composite?.width).toBe(8);
    expect(back.composite?.url).toMatch(/^blob:/);
  });

  it('writes project.json with the documented format header and file refs, not object URLs', async () => {
    const files = unzipSync(await readAll(await saveProject(richDoc())));
    const root = JSON.parse(new TextDecoder().decode(files['project.json']));
    expect(root).toMatchObject({ format: 'mls-project', version: 1, app: 'Ming Layer Studio' });
    expect(root.doc.layers[0].raster.file).toBe('rasters/layer-0000.png');
    expect(root.doc.layers[2].vector.file).toBe('vectors/layer-0002.markup');
    expect(new TextDecoder().decode(files['vectors/layer-0002.markup'])).toBe(VECTOR.markup);
    expect(JSON.stringify(root)).not.toMatch(/blob:/);
    expect(Object.keys(files).sort()).toEqual([
      'project.json',
      'rasters/composite.png', 'rasters/layer-0000.png', 'rasters/layer-0001.png', 'rasters/layer-0002.png',
      'rasters/source.png', 'vectors/layer-0002.markup',
    ]);
  });

  it('never stores endpoints or keys, even from polluted document objects', async () => {
    const doc = richDoc() as StudioDoc & Record<string, unknown>;
    doc.apiKey = 'sk-x';
    doc.baseUrl = 'http://10.0.0.5:8091';
    (doc.layers[0] as unknown as Record<string, unknown>).provenance = {
      model: 'm', apiKey: 'sk-x', baseUrl: 'http://10.0.0.5:8091',
    };
    connState.layer.apiKey = 'sk-layer-SECRET-KEY';
    const files = unzipSync(await readAll(await saveProject(doc)));
    for (const [name, bytes] of Object.entries(files)) {
      const text = new TextDecoder().decode(bytes);
      for (const f of ['sk-x', 'sk-live', 'sk-layer', '10.0.0.5', 'apiKey', 'baseUrl']) {
        expect(text.includes(f), name + ' contains ' + f).toBe(false);
      }
    }
  });

  it('strips PNG text chunks from stored rasters', async () => {
    const dirty = makePng(4, 4, [tEXt('Comment', 'http://10.0.0.5:8091')]);
    const doc = makeDoc({
      layers: [makeLayer('bg', 'Bg', { raster: { url: 'blob:x', blob: new Blob([dirty as BlobPart], { type: 'image/png' }), width: 4, height: 4 } })],
    });
    const files = unzipSync(await readAll(await saveProject(doc)));
    expect(new TextDecoder().decode(files['rasters/layer-0000.png']).includes('10.0.0.5')).toBe(false);
  });

  it('re-sanitizes vector markup on load', async () => {
    const doc = makeDoc({
      layers: [makeLayer('vec', 'V', { mode: 'vector', vector: { ...VECTOR, markup: '<path d="M0 0"/><script>alert(1)</script>' } })],
    });
    const back = await loadProject(await saveProject(doc));
    expect(back.layers[0].vector?.markup).toBe('<path d="M0 0"/>');
  });

  it('fetches raster bytes for URL-only layers when saving', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(makePng(4, 4) as BlobPart, { status: 200 })));
    const doc = makeDoc({ layers: [makeLayer('demo', 'Demo', { kind: 'demo', raster: { url: '/demos/a/l.png', width: 4, height: 4 } })] });
    const back = await loadProject(await saveProject(doc));
    expect(back.layers[0].raster?.width).toBe(4);
    vi.unstubAllGlobals();
  });
});

describe('project load validation', () => {
  function projectArchive(root: unknown, extra: Record<string, Uint8Array> = {}): Blob {
    const files: Record<string, Uint8Array> = { 'project.json': strToU8(JSON.stringify(root)), ...extra };
    return new Blob([zipSync(files) as BlobPart]);
  }

  it('rejects a file that is not a project', async () => {
    await expect(loadProject(projectArchive({ format: 'other', version: 1 }))).rejects.toThrow(/Not a Ming Layer Studio project/);
  });

  it('rejects unsupported versions', async () => {
    await expect(loadProject(projectArchive({ format: 'mls-project', version: 2, doc: {} }))).rejects.toThrow(/Unsupported project version: 2/);
  });

  it('rejects archives without project.json and invalid JSON', async () => {
    await expect(loadProject(new Blob([zipSync({ 'x.png': strToU8('x') }) as BlobPart]))).rejects.toThrow(/Unexpected entry|project.json is missing/);
    await expect(loadProject(new Blob([zipSync({ 'project.json': strToU8('{nope') }) as BlobPart]))).rejects.toThrow(/not valid JSON/);
  });

  it('rejects zip-slip paths', async () => {
    for (const bad of ['../evil.png', 'rasters/../../evil.png', '/etc/passwd', 'rasters\\..\\x.png', 'C:/x']) {
      const blob = new Blob([zipSync({ 'project.json': strToU8('{}'), [bad]: strToU8('x') }) as BlobPart]);
      await expect(loadProject(blob), bad).rejects.toThrow();
    }
  });

  it('rejects unexpected entry names even when they are safe', async () => {
    const blob = new Blob([zipSync({ 'project.json': strToU8('{}'), 'notes.txt': strToU8('hi') }) as BlobPart]);
    await expect(loadProject(blob)).rejects.toThrow(/Unexpected entry/);
  });

  it('rejects archives over the uncompressed size cap', async () => {
    const doc = makeDoc();
    const blob = await saveProject(doc);
    await expect(loadProjectWithLimits(blob, { maxBytes: 200, maxEntries: 100 })).rejects.toThrow(/too large/);
  });

  it('rejects archives with too many entries', async () => {
    const blob = await saveProject(makeDoc());
    await expect(loadProjectWithLimits(blob, { maxBytes: 1e9, maxEntries: 1 })).rejects.toThrow(/Too many entries/);
  });

  it('rejects references to missing files and invalid layer data', async () => {
    const good = JSON.parse(new TextDecoder().decode(unzipSync(await readAll(await saveProject(makeDoc())))['project.json']));
    const missing = JSON.parse(JSON.stringify(good));
    missing.doc.layers[0].raster.file = 'rasters/layer-0000.jpg';
    await expect(loadProject(projectArchive(missing))).rejects.toThrow(/missing/);

    const badOpacity = JSON.parse(JSON.stringify(good));
    badOpacity.doc.layers[0].opacity = 4;
    await expect(loadProject(projectArchive(badOpacity, { 'rasters/layer-0000.png': makePng(4, 4), 'rasters/layer-0001.png': makePng(4, 4) }))).rejects.toThrow(/opacity/);

    const badKind = JSON.parse(JSON.stringify(good));
    badKind.doc.layers[0].kind = 'shell';
    await expect(loadProject(projectArchive(badKind))).rejects.toThrow(/kind/);
  });
});
