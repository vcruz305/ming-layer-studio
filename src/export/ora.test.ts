import { describe, it, expect, vi, beforeEach } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import type { StudioDoc } from '../types';
import { renderDocToCanvas } from '../canvas/render';
import { exportOra } from './ora';
import { isPng } from './png';
import { makeDoc, makeLayer, makePng } from './testing/fixtures';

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

vi.mock('./sanitize', () => ({ sanitizeSvgMarkup: vi.fn((m: string) => m) }));

beforeEach(() => {
  vi.mocked(renderDocToCanvas).mockClear();
});

/** Reads the first local file header of a zip and returns name, method and the raw bytes it spans. */
function firstLocalHeader(zip: Uint8Array) {
  const dv = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const sig = dv.getUint32(0, true);
  const method = dv.getUint16(8, true);
  const compSize = dv.getUint32(18, true);
  const nameLen = dv.getUint16(26, true);
  const extraLen = dv.getUint16(28, true);
  const name = strFromU8(zip.subarray(30, 30 + nameLen));
  const dataStart = 30 + nameLen + extraLen;
  return { sig, method, compSize, name, data: zip.subarray(dataStart, dataStart + compSize) };
}

function stackLayers(xml: string): { name: string; src: string; visibility: string; opacity: string; x: string; y: string }[] {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  return Array.from(doc.querySelectorAll('layer')).map((el) => ({
    name: el.getAttribute('name') ?? '',
    src: el.getAttribute('src') ?? '',
    visibility: el.getAttribute('visibility') ?? '',
    opacity: el.getAttribute('opacity') ?? '',
    x: el.getAttribute('x') ?? '',
    y: el.getAttribute('y') ?? '',
  }));
}

describe('OpenRaster export', () => {
  it('puts mimetype first, stored, with the OpenRaster content type', async () => {
    const zip = new Uint8Array(await (await exportOra(makeDoc())).arrayBuffer());
    const h = firstLocalHeader(zip);
    expect(h.sig).toBe(0x04034b50);
    expect(h.name).toBe('mimetype');
    expect(h.method).toBe(0);
    expect(strFromU8(h.data)).toBe('image/openraster');
  });

  it('writes stack.xml with the top-most layer first and the expected entries', async () => {
    const doc = makeDoc({
      layers: [
        makeLayer('bg', 'Background'),
        makeLayer('mid', 'Middle', { visible: false, opacity: 0.25 }),
        makeLayer('top', 'Top & <Front>'),
      ],
    });
    const files = unzipSync(new Uint8Array(await (await exportOra(doc)).arrayBuffer()));
    expect(Object.keys(files).sort()).toEqual([
      'Thumbnails/thumbnail.png', 'data/01-background.png', 'data/02-middle.png', 'data/03-top-front.png',
      'mergedimage.png', 'mimetype', 'stack.xml',
    ]);
    const xml = strFromU8(files['stack.xml']);
    expect(xml).toContain('<image w="8" h="8" version="0.0.3">');
    const layers = stackLayers(xml);
    expect(layers.map((l) => l.name)).toEqual(['Top & <Front>', 'Middle', 'Background']);
    expect(layers[0].src).toBe('data/03-top-front.png');
    expect(layers[1]).toMatchObject({ visibility: 'hidden', opacity: '0.25' });
    expect(layers[2]).toMatchObject({ visibility: 'visible', opacity: '1', x: '0', y: '0' });
    for (const l of layers) expect(isPng(files[l.src])).toBe(true);
    expect(isPng(files['mergedimage.png'])).toBe(true);
    expect(isPng(files['Thumbnails/thumbnail.png'])).toBe(true);
  });

  it('keeps the original raster at bounds offsets when the layer is pristine', async () => {
    const original = makePng(4, 4);
    const doc = makeDoc({
      layers: [makeLayer('hair', 'Hair', {
        bounds: { x: 2, y: 3, w: 4, h: 4 },
        raster: { url: 'blob:x', blob: new Blob([original as BlobPart], { type: 'image/png' }), width: 4, height: 4 },
      })],
    });
    vi.mocked(renderDocToCanvas).mockClear();
    const files = unzipSync(new Uint8Array(await (await exportOra(doc)).arrayBuffer()));
    const layer = stackLayers(strFromU8(files['stack.xml']))[0];
    expect(layer).toMatchObject({ x: '2', y: '3' });
    expect(Array.from(files[layer.src])).toEqual(Array.from(original));
    // only the flattened merge and the thumbnail are rendered; no baking for pristine layers
    expect(vi.mocked(renderDocToCanvas).mock.calls.map((c) => c[1]?.only)).toEqual([undefined, undefined]);
  });

  it('bakes transformed, tinted or text layers at doc size with x=y=0 and without layer opacity', async () => {
    const doc = makeDoc({
      layers: [
        makeLayer('moved', 'Moved', {
          transform: { x: 5, y: 0, scaleX: 1, scaleY: 1, rotation: 0 }, opacity: 0.4,
        }),
        makeLayer('txt', 'Caption', { kind: 'text', mode: 'text', raster: undefined, text: {
          text: 'Hi', fontFamily: 'sans-serif', fontSize: 12, fontWeight: 400, color: '#000', align: 'left', letterSpacing: 0,
        } }),
      ],
    });
    const files = unzipSync(new Uint8Array(await (await exportOra(doc)).arrayBuffer()));
    const layers = stackLayers(strFromU8(files['stack.xml']));
    expect(layers.map((l) => [l.x, l.y, l.opacity])).toEqual([['0', '0', '1'], ['0', '0', '0.4']]);
    const bakeCalls = vi.mocked(renderDocToCanvas).mock.calls.filter((c) => c[1]?.only);
    expect(bakeCalls.map((c) => c[1]?.only)).toEqual([['moved'], ['txt']]); // back-to-front order
    // baked layers are rendered with opacity forced to 1 so the stored opacity attribute is not applied twice
    const movedRender = bakeCalls.find((c) => c[1]?.only?.[0] === 'moved');
    const movedLayer = movedRender?.[0].layers.find((l: { id: string }) => l.id === 'moved');
    expect(movedLayer?.opacity).toBe(1);
  });

  it('renders the thumbnail no larger than 256px on its long side', async () => {
    const doc = makeDoc({ width: 1000, height: 500, layers: [] });
    vi.mocked(renderDocToCanvas).mockClear();
    await exportOra(doc);
    const thumbCall = vi.mocked(renderDocToCanvas).mock.calls.find((c) => c[1]?.scale !== undefined);
    expect(thumbCall?.[1]?.scale).toBeCloseTo(0.256);
    expect(thumbCall?.[1]?.background).toBeNull();
  });

  it('keeps endpoints and keys out of the file even when the document is polluted', async () => {
    const doc = makeDoc() as StudioDoc & Record<string, unknown>;
    doc.apiKey = 'sk-x';
    doc.baseUrl = 'http://10.0.0.5:8091';
    const bg = doc.layers[0] as unknown as Record<string, unknown>;
    bg.provenance = { model: 'm', baseUrl: 'http://10.0.0.5:8091', apiKey: 'sk-x' };
    connState.layer.apiKey = 'sk-layer-SECRET-KEY';
    const files = unzipSync(new Uint8Array(await (await exportOra(doc)).arrayBuffer()));
    for (const [name, bytes] of Object.entries(files)) {
      const text = strFromU8(bytes, true);
      for (const f of ['sk-x', 'sk-live', 'sk-layer', '10.0.0.5', '10.0.0.6', 'apiKey', 'baseUrl']) {
        expect(text.includes(f), name + ' contains ' + f).toBe(false);
      }
    }
  });
});

