import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DecomposeResult, DecompositionMeta, DemoManifest, StudioDoc } from '../types';
import { IDENTITY } from '../types';
import { dedupeName, docFromDemo, docFromImage, joinUrl, layersFromDecompose, newLayerId } from './importers';

let urlCounter = 0;
beforeEach(() => {
  urlCounter = 0;
  vi.stubGlobal('URL', Object.assign(URL, {
    createObjectURL: vi.fn(() => `blob:fake/${++urlCounter}`),
    revokeObjectURL: vi.fn(),
  }));
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('ids and names', () => {
  it('newLayerId slugifies and avoids collisions', () => {
    expect(newLayerId('Hair Strands!', [])).toBe('hair-strands');
    expect(newLayerId('Hair Strands!', ['hair-strands'])).toBe('hair-strands-2');
    expect(newLayerId('Hair Strands!', ['hair-strands', 'hair-strands-2'])).toBe('hair-strands-3');
    expect(newLayerId('Café Ümlaut', [])).toBe('cafe-umlaut');
    expect(newLayerId('', [])).toBe('layer');
    expect(newLayerId('头发', [])).toBe('layer');
    expect(newLayerId('头发', ['layer'])).toBe('layer-2');
  });

  it('newLayerId output matches the [a-z0-9-] id rule', () => {
    const id = newLayerId('  --Weird__Name 123 ✨ --  ', []);
    expect(id).toMatch(/^[a-z0-9-]+$/);
    expect(id).toBe('weird-name-123');
  });

  it('dedupeName appends (n)', () => {
    expect(dedupeName('Sky', [])).toBe('Sky');
    expect(dedupeName('Sky', ['Sky'])).toBe('Sky (2)');
    expect(dedupeName('Sky', ['Sky', 'Sky (2)'])).toBe('Sky (3)');
  });

  it('joinUrl joins relative paths onto a bundle base and passes absolute URLs through', () => {
    expect(joinUrl('/ming-layer-studio/demos/cat/', 'layers/hat.png')).toBe('/ming-layer-studio/demos/cat/layers/hat.png');
    expect(joinUrl('/demos/cat', './source.png')).toBe('/demos/cat/source.png');
    expect(joinUrl('/demos/cat/', 'https://cdn.example/x.png')).toBe('https://cdn.example/x.png');
  });
});

describe('docFromImage', () => {
  it('decodes natural size, keeps the blob, and creates no layers', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 640, height: 480, close: vi.fn() })));
    const blob = new Blob(['png'], { type: 'image/png' });
    const doc = await docFromImage(blob, 'photo.png');
    expect(doc.width).toBe(640);
    expect(doc.height).toBe(480);
    expect(doc.name).toBe('photo.png');
    expect(doc.layers).toEqual([]);
    expect(doc.source).toMatchObject({ url: 'blob:fake/1', width: 640, height: 480, name: 'photo.png' });
    expect(doc.source!.blob).toBe(blob);
    expect(doc.id).toMatch(/^doc-/);
  });

  it('wraps decode failures with a readable message', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn(async () => {
      throw new Error('bad header');
    }));
    await expect(docFromImage(new Blob(['x']), 'bad.bin')).rejects.toThrow(/Could not decode image "bad.bin": bad header/);
  });

  it('rejects zero-size images', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 0, height: 0 })));
    await expect(docFromImage(new Blob(['x']), 'empty')).rejects.toThrow(/no pixels/);
  });
});

function baseDoc(): StudioDoc {
  return { id: 'd', name: 'd', width: 1024, height: 768, layers: [], meta: { createdAt: 'now' } };
}

describe('layersFromDecompose', () => {
  const meta: DecompositionMeta = {
    model: 'inclusionAI/Ming-Image-0.2-Design-Layer', runtime: 'ming-bridge 0.1', mode: 'semantic',
    prompt: 'split', workingSize: [512, 512], ms: 1200, seed: 7, steps: 30, cfg: 4,
  };

  it('maps BACK-to-FRONT layers to doc-sized bounds with real raster sizes and provenance', async () => {
    const r: DecomposeResult = {
      workingSize: [512, 512],
      ms: 900,
      requestPrompt: 'exact prompt',
      meta: {},
      composite: { image: new Blob(['c']), width: 512, height: 512, ms: 5, meta: {} },
      layers: [
        { name: 'Background', image: new Blob(['b']), width: 512, height: 512, modelIndex: 2 },
        { name: 'Sky', image: new Blob(['s']), width: 512, height: 256, modelIndex: 0 },
        { name: 'Sky', image: new Blob(['t']), width: 512, height: 256, modelIndex: 1 },
      ],
    };
    const { layers, composite } = await layersFromDecompose(r, baseDoc(), meta);
    expect(layers.map((l) => l.name)).toEqual(['Background', 'Sky', 'Sky (2)']);
    expect(layers.map((l) => l.id)).toEqual(['background', 'sky', 'sky-2']);
    for (const l of layers) {
      expect(l.bounds).toEqual({ x: 0, y: 0, w: 1024, h: 768 });
      expect(l.transform).toEqual(IDENTITY);
      expect(l.kind).toBe('ming-layer');
      expect(l.mode).toBe('raster');
      expect(l.visible && !l.locked).toBe(true);
      expect(l.provenance).toMatchObject({ model: meta.model, runtime: meta.runtime, workingSize: [512, 512], prompt: 'exact prompt', seed: 7 });
    }
    expect(layers[1].raster).toMatchObject({ width: 512, height: 256 });
    expect(layers[0].provenance!.modelIndex).toBe(2);
    expect(composite).toMatchObject({ width: 512, height: 512 });
    // The doc keeps the source size; layers are not rescaled in the data model.
    expect(baseDoc().width).toBe(1024);
  });

  it('works without a composite and with no layers', async () => {
    const out = await layersFromDecompose({ workingSize: [64, 64], ms: 1, requestPrompt: '', meta: {}, layers: [] }, baseDoc(), meta);
    expect(out.layers).toEqual([]);
    expect(out.composite).toBeUndefined();
  });
});

describe('docFromDemo', () => {
  const manifest: DemoManifest = {
    id: 'cat', title: 'Cat', description: 'd', width: 800, height: 600,
    source: 'source.png', composite: 'composite.png', thumbnail: 't.png',
    layers: [
      { name: 'Background', file: 'layers/bg.png', x: 0, y: 0, w: 800, h: 600 },
      { name: 'Cat', file: 'layers/cat.png', x: 100, y: 120, w: 300, h: 400 },
    ],
    generation: { model: 'm', prompt: 'p', width: 800, height: 600 },
    decomposition: { model: 'm', runtime: 'r', mode: 'semantic', prompt: 'p', workingSize: [512, 512], ms: 10 },
  };

  it('builds a precomputed demo doc with joined URLs and bounds from the manifest', async () => {
    const doc = await docFromDemo(manifest, '/ming-layer-studio/demos/cat/');
    expect(doc.id).toBe('demo-cat');
    expect(doc.name).toBe('Cat');
    expect(doc.source!.url).toBe('/ming-layer-studio/demos/cat/source.png');
    expect(doc.composite!.url).toBe('/ming-layer-studio/demos/cat/composite.png');
    expect(doc.layers.map((l) => l.name)).toEqual(['Background', 'Cat']);
    expect(doc.layers[1]).toMatchObject({
      kind: 'demo', mode: 'raster', bounds: { x: 100, y: 120, w: 300, h: 400 },
      raster: { url: '/ming-layer-studio/demos/cat/layers/cat.png', width: 300, height: 400 },
      provenance: { precomputed: true, workingSize: [512, 512], runtime: 'r' },
    });
    expect(doc.meta.demo).toBe(true);
    expect(doc.meta.decomposition!.precomputed).toBe(true);
    expect(doc.meta.generation!.precomputed).toBe(true);
  });

  it('omits the composite when the manifest has none', async () => {
    const doc = await docFromDemo({ ...manifest, composite: undefined }, 'x/');
    expect(doc.composite).toBeUndefined();
  });
});
