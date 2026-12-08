import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import type { StudioDoc, VectorData } from '../types';
import { renderDocToCanvas } from '../canvas/render';
import { exportSvg, validateSvg } from './svg';
import { exportZip, defaultSvgModes } from './bundle';
import { exportFlattenedPng, exportLayerPng } from './raster';
import { assertArchiveClean, findLeaks, scrubText } from './guard';
import { isPng, stripPngMetadata } from './png';
import { downloadBlob } from './download';
import { makeDoc, makeLayer, makePng, readAll, tEXt } from './testing/fixtures';

const connState = vi.hoisted(() => ({
  design: { apiKey: 'sk-live-SECRET-VALUE', baseUrl: 'http://10.0.0.5:8091/v1', protocol: 'vllm-omni', timeoutMs: 1000 },
  layer: { apiKey: undefined as string | undefined, baseUrl: 'http://10.0.0.6:8092/v1', protocol: 'vllm-omni', timeoutMs: 1000 },
}));

vi.mock('../state/connection', () => ({
  useConnection: { getState: () => connState },
}));

vi.mock('../canvas/render', async () => {
  const f = await import('./testing/fixtures');
  return {
    renderDocToCanvas: vi.fn(async (doc: { width: number; height: number }, opts?: { scale?: number }) => f.fakeCanvas(doc as StudioDoc, opts)),
    applyTint: vi.fn(),
  };
});

vi.mock('./svg', () => ({
  exportSvg: vi.fn(async (_doc: unknown, mode: string) => ({
    svg: '<svg xmlns="http://www.w3.org/2000/svg" data-mode="' + mode + '"></svg>',
    bytes: 0, pathCount: 0, imageCount: 0, warnings: [],
  })),
  validateSvg: vi.fn(() => ({ ok: true, problems: [] as string[] })),
}));

vi.mock('./sanitize', () => ({
  sanitizeSvgMarkup: vi.fn((m: string) => m.replace(/<script[\s\S]*?<\/script>/gi, '')),
}));

const VECTOR: VectorData = {
  markup: '<path d="M0 0L4 0L4 4Z" fill="#000"/><script>alert(1)</script>',
  pathCount: 1, bytes: 40, preset: 'logo', params: { tolerance: 2, invert: false }, ms: 3,
};

function vectorDoc(): StudioDoc {
  return makeDoc({
    layers: [
      makeLayer('bg', 'Background'),
      makeLayer('vec', 'Badge', { mode: 'vector', vector: VECTOR }),
    ],
  });
}

async function readZip(blob: Blob): Promise<Record<string, Uint8Array>> {
  return unzipSync(await readAll(blob));
}

function textOf(files: Record<string, Uint8Array>, name: string): string {
  return strFromU8(files[name]);
}

beforeEach(() => {
  vi.mocked(renderDocToCanvas).mockClear();
  vi.mocked(exportSvg).mockClear();
  vi.mocked(validateSvg).mockReset();
  vi.mocked(validateSvg).mockImplementation(() => ({ ok: true, problems: [] }));
  connState.layer.apiKey = undefined;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('ZIP bundle layout', () => {
  it('writes source, numbered back-to-front layers, flattened, SVGs and manifest', async () => {
    const doc = makeDoc({
      composite: { url: 'blob:c', blob: new Blob([makePng(8, 8) as BlobPart], { type: 'image/png' }), width: 8, height: 8 },
      layers: [makeLayer('bg', 'Background'), makeLayer('hair', 'Hair Highlight'), makeLayer('vec', 'Badge', { mode: 'vector', vector: VECTOR })],
    });
    const files = await readZip(await exportZip(doc));
    expect(Object.keys(files).sort()).toEqual([
      'composite.png',
      'export-hybrid.svg',
      'export-raster.svg',
      'flattened.png',
      'layers/01-background.png',
      'layers/02-hair-highlight.png',
      'layers/03-badge.png',
      'manifest.json',
      'source/photo.png',
      'vectors/03-badge.svg',
    ]);
    expect(isPng(files['layers/01-background.png'])).toBe(true);
    expect(isPng(files['flattened.png'])).toBe(true);
  });

  it('wraps and re-sanitizes vector markup in a standalone SVG', async () => {
    const files = await readZip(await exportZip(vectorDoc()));
    const svg = textOf(files, 'vectors/02-badge.svg');
    expect(svg.startsWith('<?xml')).toBe(true);
    expect(svg).toContain('<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4" viewBox="0 0 4 4">');
    expect(svg).toContain('<path d="M0 0L4 0L4 4Z" fill="#000"/>');
    expect(svg).not.toContain('<script');
  });

  it('includes the vector SVG mode only when every visible layer is vector or text', () => {
    expect(defaultSvgModes(makeDoc())).toEqual(['hybrid', 'raster']);
    const allVector = makeDoc({ layers: [makeLayer('a', 'A', { mode: 'vector', vector: VECTOR })] });
    expect(defaultSvgModes(allVector)).toEqual(['hybrid', 'raster', 'vector']);
    const mixed = makeDoc({ layers: [makeLayer('a', 'A', { mode: 'vector', vector: VECTOR }), makeLayer('b', 'B')] });
    expect(defaultSvgModes(mixed)).toEqual(['hybrid', 'raster']);
  });

  it('honours explicit svgModes and rejects unknown ones', async () => {
    const files = await readZip(await exportZip(makeDoc(), { svgModes: ['vector'] }));
    expect(Object.keys(files)).toContain('export-vector.svg');
    expect(Object.keys(files)).not.toContain('export-hybrid.svg');
    await expect(exportZip(makeDoc(), { svgModes: ['bogus' as never] })).rejects.toThrow(/Unknown SVG mode/);
  });

  it('aborts when an SVG fails validation', async () => {
    vi.mocked(validateSvg).mockImplementation(() => ({ ok: false, problems: ['<image> in vector export'] }));
    await expect(exportZip(makeDoc())).rejects.toThrow(/failed validation/);
  });

  it('blocks an endpoint that slips past the SVG layer (final guard)', async () => {
    vi.mocked(exportSvg).mockImplementationOnce(async () => ({
      svg: '<svg xmlns="http://www.w3.org/2000/svg"><!-- http://10.0.0.5:8091 --></svg>',
      bytes: 0, pathCount: 0, imageCount: 0, warnings: [],
    }));
    await expect(exportZip(makeDoc())).rejects.toThrow(/Export blocked/);
  });
});

describe('ZIP manifest', () => {
  it('uses an explicit allow-list and records models, params and seed', async () => {
    const doc = makeDoc({
      meta: {
        createdAt: '2026-12-01T00:00:00.000Z',
        generation: { model: 'inclusionAI/Ming-Image-0.2-Design-Layer', prompt: 'a logo', width: 8, height: 8, seed: 42, steps: 20, cfg: 4.5, ms: 1200 },
        decomposition: {
          model: 'inclusionAI/Ming-Image-0.2-Design-Layer', runtime: 'ming-bridge 0.1', mode: 'semantic', prompt: 'split it',
          workingSize: [512, 512], ms: 9000, seed: 7, steps: 30, cfg: 3, bucket: 512,
        },
      },
      layers: [
        makeLayer('bg', 'Background', { provenance: { model: 'm', runtime: 'ming-bridge 0.1', modelIndex: 2, seed: 7, workingSize: [512, 512] } }),
        makeLayer('vec', 'Badge', { mode: 'vector', vector: VECTOR, opacity: 0.5, tint: '#ff0000' }),
      ],
    });
    const files = await readZip(await exportZip(doc));
    const m = JSON.parse(textOf(files, 'manifest.json'));
    expect(m.app).toBe('Ming Layer Studio');
    expect(m.version).toBe('0.1.0');
    expect(m.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/); // export time, not doc.meta.createdAt
    expect(m.doc).toEqual({ width: 8, height: 8, name: 'Test doc' });
    expect(m.layers.map((l: { id: string }) => l.id)).toEqual(['bg', 'vec']);
    expect(m.layers[0]).toMatchObject({
      index: 0, name: 'Background', kind: 'ming-layer', mode: 'raster', visible: true, locked: false, opacity: 1,
      tint: null, files: { raster: 'layers/01-background.png', vector: null },
      provenance: { model: 'm', runtime: 'ming-bridge 0.1', modelIndex: 2, seed: 7, workingSize: [512, 512], prompt: null },
    });
    expect(m.layers[1]).toMatchObject({
      opacity: 0.5, tint: '#ff0000', mode: 'vector',
      files: { raster: 'layers/02-badge.png', vector: 'vectors/02-badge.svg' },
      vector: { preset: 'logo', pathCount: 1, params: { tolerance: 2, invert: false }, ms: 3 },
    });
    expect(m.generation).toMatchObject({ model: 'inclusionAI/Ming-Image-0.2-Design-Layer', seed: 42, steps: 20, cfg: 4.5 });
    expect(m.decomposition).toMatchObject({ mode: 'semantic', workingSize: [512, 512], seed: 7, bucket: 512 });
  });

  it('never writes endpoints or keys, even when document objects were polluted', async () => {
    const doc = makeDoc() as StudioDoc & Record<string, unknown>;
    doc.apiKey = 'sk-x';
    doc.baseUrl = 'http://10.0.0.5:8091';
    (doc.meta as unknown as Record<string, unknown>).endpoint = { apiKey: 'sk-x', baseUrl: 'http://10.0.0.5:8091' };
    const bg = doc.layers[0] as unknown as Record<string, unknown>;
    bg.apiKey = 'sk-x';
    bg.baseUrl = 'http://10.0.0.5:8091';
    bg.provenance = { model: 'm', baseUrl: 'http://10.0.0.5:8091', apiKey: 'sk-x', Authorization: 'Bearer sk-x' };
    (doc.layers[1] as unknown as Record<string, unknown>).raster = {
      url: 'http://10.0.0.5:8091/v1/files/x.png', width: 4, height: 4,
      blob: new Blob([makePng(4, 4) as BlobPart], { type: 'image/png' }),
    };
    connState.layer.apiKey = 'sk-layer-SECRET-KEY';

    const files = await readZip(await exportZip(doc));
    const forbidden = ['sk-x', 'sk-live', 'sk-layer', 'SECRET', '10.0.0.5', '10.0.0.6', '8091', 'apiKey', 'baseUrl', 'Authorization', 'Bearer'];
    for (const [name, bytes] of Object.entries(files)) {
      const text = strFromU8(bytes, true);
      for (const f of forbidden) expect(text.includes(f), name + ' contains ' + f).toBe(false);
      expect(text.replace(/http:\/\/www\.w3\.org\/2000\/svg/g, '').includes('http://'), name).toBe(false);
    }
  });

  it('scrubs URLs and private addresses typed into user text', async () => {
    const doc = makeDoc({
      name: 'logo from http://10.0.0.5:8091/v1',
      layers: [
        makeLayer('bg', 'see https://intranet.example/x', {
          provenance: { model: 'm', prompt: 'a cat, call localhost:8091 with Bearer abc123' },
        }),
      ],
    });
    const files = await readZip(await exportZip(doc));
    const m = JSON.parse(textOf(files, 'manifest.json'));
    expect(m.doc.name).not.toMatch(/10\.0\.0\.5|http/);
    expect(m.layers[0].name).toBe('see [link removed]');
    expect(m.layers[0].provenance.prompt).not.toMatch(/localhost|abc123|Bearer/);
  });

  it('strips text chunks from original rasters so model metadata cannot leak through them', async () => {
    const dirty = makePng(4, 4, [tEXt('Comment', 'http://10.0.0.5:8091/v1 key=sk-live-SECRET-VALUE')]);
    const doc = makeDoc({
      layers: [makeLayer('bg', 'Background', { raster: { url: 'blob:x', blob: new Blob([dirty as BlobPart], { type: 'image/png' }), width: 4, height: 4 } })],
    });
    const files = await readZip(await exportZip(doc));
    const text = strFromU8(files['layers/01-background.png'], true);
    expect(text).not.toContain('tEXt');
    expect(text).not.toContain('10.0.0.5');
    expect(text).not.toContain('SECRET');
    expect(isPng(files['layers/01-background.png'])).toBe(true);
  });

  it('fetches raster bytes for layers that only carry a URL (demo assets)', async () => {
    const fetchMock = vi.fn(async () => new Response(makePng(4, 4) as BlobPart, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const doc = makeDoc({
      layers: [makeLayer('demo', 'Demo', { kind: 'demo', raster: { url: '/demos/x/layer.png', width: 4, height: 4 } })],
    });
    const files = await readZip(await exportZip(doc));
    expect(fetchMock).toHaveBeenCalledWith('/demos/x/layer.png');
    expect(isPng(files['layers/01-demo.png'])).toBe(true);
  });
});

describe('flattened and single-layer PNG', () => {
  it('flattened PNG renders with a transparent background', async () => {
    const blob = await exportFlattenedPng(makeDoc());
    expect(blob.type).toBe('image/png');
    expect(isPng(await readAll(blob))).toBe(true);
    expect(vi.mocked(renderDocToCanvas).mock.calls.at(-1)?.[1]).toEqual({ background: null });
  });

  it('single-layer PNG renders only that layer at full doc size, keeping its opacity', async () => {
    const doc = makeDoc({
      layers: [makeLayer('bg', 'Background'), makeLayer('hair', 'Hair', { opacity: 0.5, visible: false })],
    });
    const blob = await exportLayerPng(doc, 'hair');
    expect(isPng(await readAll(blob))).toBe(true);
    const last = vi.mocked(renderDocToCanvas).mock.calls.at(-1);
    expect(last?.[1]).toEqual({ only: ['hair'], background: null });
    expect(last?.[0].width).toBe(doc.width);
    expect(last?.[0].height).toBe(doc.height);
    expect(last?.[0].layers.find((l) => l.id === 'hair')).toMatchObject({ visible: true, opacity: 0.5 });
  });

  it('single-layer PNG rejects unknown ids', async () => {
    await expect(exportLayerPng(makeDoc(), 'nope')).rejects.toThrow(/No layer/);
  });
});

describe('leak guard', () => {
  it('flags URLs, localhost, private IPv4, credentials and configured secrets', () => {
    const opts = { strict: true, secrets: ['sk-live-SECRET-VALUE'] };
    expect(findLeaks(new TextEncoder().encode('{"u":"http://10.0.0.5:8091"}'), opts)).toEqual(
      expect.arrayContaining(['URL', 'private IPv4 address']),
    );
    expect(findLeaks(new TextEncoder().encode('localhost'), opts)).toEqual(['localhost reference']);
    expect(findLeaks(new TextEncoder().encode('Authorization: x'), opts)).toEqual(['credential-like token']);
    expect(findLeaks(new TextEncoder().encode('k=sk-live-SECRET-VALUE'), opts)).toEqual(['configured endpoint or key value']);
  });

  it('allows the SVG and XLink namespace URIs and decimal coordinates that merely look like IPs', () => {
    const opts = { strict: true, secrets: [] };
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><path d="M10.5.3 110.0.0.1 127.5"/></svg>';
    expect(findLeaks(new TextEncoder().encode(svg), opts)).toEqual([]);
  });

  it('non-strict mode (projects) only forbids configured secret values', () => {
    const bytes = new TextEncoder().encode('see https://example.com at 10.0.0.5 apiKey');
    expect(findLeaks(bytes, { strict: false, secrets: [] })).toEqual([]);
    expect(findLeaks(bytes, { strict: false, secrets: ['10.0.0.5'] })).toHaveLength(1);
  });

  it('scrubText redacts every category in free text', () => {
    const out = scrubText('x https://a.b/c y 192.168.1.9 localhost Bearer tok apiKey sk-live-SECRET-VALUE', ['sk-live-SECRET-VALUE']);
    expect(out).toBe('x [link removed] y [address removed] [host removed] [credential removed] [credential removed] [credential removed]');
  });

  it('assertArchiveClean throws naming the offending entry', () => {
    const m = new Map([['ok.txt', new TextEncoder().encode('fine')], ['bad.json', new TextEncoder().encode('http://10.0.0.5')]]);
    expect(() => assertArchiveClean(m, { strict: true, secrets: [] })).toThrow(/bad\.json/);
  });
});

describe('PNG metadata stripping', () => {
  it('removes tEXt/zTXt/iTXt/eXIf and keeps the image chunks in order', () => {
    const src = makePng(2, 2, [tEXt('Software', 'x'), { type: 'eXIf', data: new Uint8Array([1, 2]) }]);
    const out = stripPngMetadata(src);
    const types: string[] = [];
    let p = 8;
    while (p < out.length) {
      const len = (out[p] << 24) >>> 0 | (out[p + 1] << 16) | (out[p + 2] << 8) | out[p + 3];
      types.push(String.fromCharCode(out[p + 4], out[p + 5], out[p + 6], out[p + 7]));
      p += 12 + len;
    }
    expect(types).toEqual(['IHDR', 'IDAT', 'IEND']);
  });

  it('rejects a truncated PNG instead of copying garbage', () => {
    const src = makePng(2, 2);
    expect(() => stripPngMetadata(src.subarray(0, src.length - 6))).toThrow(/Malformed PNG/);
  });
});

describe('downloadBlob', () => {
  it('clicks an anchor with the filename and revokes the object URL afterwards', () => {
    vi.useFakeTimers();
    const createObjectURL = vi.fn(() => 'blob:test-url');
    const revokeObjectURL = vi.fn();
    Object.assign(URL, { createObjectURL, revokeObjectURL });
    const clickedAnchors: HTMLAnchorElement[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clickedAnchors.push(this);
    });
    downloadBlob(new Blob(['x']), 'my/logo:export.zip');
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(click).toHaveBeenCalledTimes(1);
    expect(clickedAnchors).toHaveLength(1);
    expect(clickedAnchors[0].download).toBe('my-logo-export.zip');
    expect(clickedAnchors[0].href).toBe('blob:test-url');
    expect(document.querySelector('a[download]')).toBeNull();
    expect(revokeObjectURL).not.toHaveBeenCalled();
    vi.runAllTimers();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:test-url');
    click.mockRestore();
    vi.useRealTimers();
  });
});
