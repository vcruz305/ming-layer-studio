// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Layer, StudioDoc, VectorData } from '../types';
import { IDENTITY } from '../types';
import { layerAffine } from '../canvas/geometry';
import { vectorizeLayer } from '../vectorization';
import { encodePng } from '../vectorization/testutil';
import { exportSvg, layerTransformAttr, validateSvg } from './svg';

vi.mock('../vectorization', () => ({
  vectorizeLayer: vi.fn(),
}));

const traced = (name: string): VectorData => ({
  markup: `<path d="M0 0L5 0L5 5Z" fill="#101010" data-src="${name}"/>`,
  pathCount: 1,
  bytes: 10,
  preset: 'detailed',
  params: {},
  ms: 1,
});

function pngBlob(color: [number, number, number]): Blob {
  const w = 4, h = 4;
  const rgba = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) rgba.set([...color, 255], i * 4);
  return new Blob([encodePng(w, h, rgba) as BlobPart], { type: 'image/png' });
}

function base(id: string, name: string, over: Partial<Layer>): Layer {
  return {
    id,
    name,
    kind: 'upload',
    visible: true,
    locked: false,
    opacity: 1,
    bounds: { x: 0, y: 0, w: 32, h: 32 },
    transform: { ...IDENTITY },
    mode: 'raster',
    tint: null,
    ...over,
  };
}

function makeDoc(): StudioDoc {
  const pngBg = pngBlob([200, 0, 0]);
  return {
    id: 'doc',
    name: 'doc',
    width: 64,
    height: 48,
    layers: [
      base('bg', 'Background', { raster: { url: 'x', blob: pngBg, width: 4, height: 4 }, tint: '#00ff00' }),
      base('hidden', 'Hidden', { visible: false, raster: { url: 'x', blob: pngBg, width: 4, height: 4 } }),
      base('shape', 'Shape', {
        mode: 'vector',
        bounds: { x: 4, y: 4, w: 20, h: 20 },
        vector: traced('shape'),
      }),
      base('title', 'Title', {
        mode: 'text',
        bounds: { x: 2, y: 30, w: 60, h: 16 },
        text: {
          text: 'Hello\nWorld',
          fontFamily: 'Inter, "Helvetica"',
          fontSize: 12,
          fontWeight: 700,
          color: '#112233',
          align: 'center',
          letterSpacing: 0,
        },
      }),
      base('photo', 'Photo', {
        bounds: { x: 0, y: 0, w: 32, h: 32 },
        transform: { x: 3, y: 2, scaleX: 1.5, scaleY: 1, rotation: 15 },
        opacity: 0.5,
        raster: { url: 'x', blob: pngBlob([0, 200, 0]), width: 4, height: 4 },
      }),
      base('traced', 'Traced', {
        bounds: { x: 40, y: 0, w: 16, h: 16 },
        raster: { url: 'x', blob: pngBlob([0, 0, 200]), width: 4, height: 4 },
      }),
    ],
    meta: { createdAt: '2026-01-01T00:00:00Z' },
  };
}

function groupIds(svg: string): string[] {
  return [...svg.matchAll(/<g id="(layer-[^"]+)"/g)].map((m) => m[1]);
}

beforeEach(() => {
  vi.mocked(vectorizeLayer).mockReset();
  vi.mocked(vectorizeLayer).mockImplementation(async (layer) => traced(layer.id));
});

describe('exportSvg structure', () => {
  it('root has namespaces, doc size and viewBox; layers are back-to-front and hidden ones are skipped', async () => {
    const r = await exportSvg(makeDoc(), 'raster');
    expect(r.svg).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(r.svg).toContain('xmlns:xlink="http://www.w3.org/1999/xlink"');
    expect(r.svg).toContain('xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape"');
    expect(r.svg).toContain('width="64" height="48" viewBox="0 0 64 48"');
    // shape and title have no raster in this fixture, so raster mode skips them (warned below)
    const ids = groupIds(r.svg);
    expect(ids).toEqual(['layer-bg', 'layer-photo', 'layer-traced']);
    expect(new Set(ids).size).toBe(ids.length);
    expect(r.svg).toContain('inkscape:groupmode="layer"');
    expect(r.bytes).toBe(new TextEncoder().encode(r.svg).length);
  });

  it('includeHidden emits hidden layers with display="none"', async () => {
    const r = await exportSvg(makeDoc(), 'raster', { includeHidden: true });
    expect(groupIds(r.svg)).toContain('layer-hidden');
    expect(r.svg).toMatch(/<g id="layer-hidden"[^>]*display="none"/);
  });

  it('raster mode: every layer is a PNG image, no paths, tint not applied without canvas (warned)', async () => {
    const r = await exportSvg(makeDoc(), 'raster');
    expect(r.pathCount).toBe(0);
    expect(r.imageCount).toBe(3); // bg, photo, traced
    expect(r.svg.match(/<image\b/g)?.length).toBe(3);
    expect(r.svg.match(/data:image\/png;base64,/g)?.length).toBe(3);
    expect(r.svg).toContain('Raster-based SVG export');
    expect(r.warnings.some((w) => w.includes('"Background": tint not applied'))).toBe(true);
    expect(r.warnings).toContain('layer "Shape": no raster data, layer omitted');
    expect(r.warnings).toContain('layer "Title": no raster data, layer omitted');
    expect(validateSvg(r.svg, 'raster').problems).toEqual([]);
  });

  it('embedded PNG bytes decode back to the original image', async () => {
    const r = await exportSvg(makeDoc(), 'raster');
    const m = r.svg.match(/<image[^>]*href="data:image\/png;base64,([^"]+)"/);
    expect(m).not.toBeNull();
    const bytes = Uint8Array.from(atob(m![1]), (c) => c.charCodeAt(0));
    expect(Array.from(bytes.slice(0, 8))).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    // first <image> is the Background layer (untinted in raster mode here), so it must equal its source PNG
    const red = new Uint8Array(4 * 4 * 4);
    for (let i = 0; i < 16; i++) red.set([200, 0, 0, 255], i * 4);
    expect(bytes).toEqual(encodePng(4, 4, red));
  });

  it('hybrid: vector layers become paths, text stays <text>, the rest are PNG', async () => {
    const r = await exportSvg(makeDoc(), 'hybrid');
    expect(r.pathCount).toBe(1);
    expect(r.imageCount).toBe(3); // bg, photo, traced (traced has no vector data -> PNG; no tracing in hybrid)
    expect(r.svg).toContain('<text');
    expect(r.svg).toContain('<tspan x="');
    expect(r.svg).toContain('>Hello</tspan>');
    expect(r.svg).toContain('>World</tspan>');
    expect(r.svg).toContain('text-anchor="middle"');
    expect(r.svg).toContain('font-family="Inter, &quot;Helvetica&quot;"');
    expect(r.svg).toContain('fill="#112233"');
    expect(r.svg).toContain('<path d="M0 0L5 0L5 5Z" fill="#101010"');
    expect(vectorizeLayer).not.toHaveBeenCalled();
    expect(validateSvg(r.svg, 'hybrid').problems).toEqual([]);
  });

  it('vector: zero <image>, no data: payloads, every layer is paths or text, raster-only layers are traced', async () => {
    const r = await exportSvg(makeDoc(), 'vector');
    expect(r.imageCount).toBe(0);
    expect(r.svg).not.toContain('<image');
    expect(r.svg).not.toContain('data:');
    // bg, photo, traced are raster-only -> 3 traces; shape is vector -> no trace
    expect(vectorizeLayer).toHaveBeenCalledTimes(3);
    expect(r.pathCount).toBe(4); // shape(1) + 3 traced(1 each)
    expect(r.svg).toContain('<text');
    expect(r.svg).toContain('Full-vector SVG export');
    expect(r.warnings).toEqual([]);
    expect(validateSvg(r.svg, 'vector')).toEqual({ ok: true, problems: [] });
  });

  it('vector: a layer that cannot be traced is omitted with a warning, the rest still export', async () => {
    vi.mocked(vectorizeLayer).mockImplementation(async (layer) => {
      if (layer.id === 'photo') throw new Error('trace boom');
      return traced(layer.id);
    });
    const r = await exportSvg(makeDoc(), 'vector');
    expect(r.warnings.some((w) => w.includes('"Photo": trace failed (trace boom)'))).toBe(true);
    expect(groupIds(r.svg)).not.toContain('layer-photo');
    expect(groupIds(r.svg)).toContain('layer-traced');
    expect(validateSvg(r.svg, 'vector').ok).toBe(true);
  });

  it('layer transform is the editor affine (canvas/geometry layerAffine), numerically identical', async () => {
    const doc = makeDoc();
    const photo = doc.layers.find((l) => l.id === 'photo')!;
    const attr = layerTransformAttr(photo);
    const m = attr.match(/matrix\(([^)]+)\)/);
    expect(m).not.toBeNull();
    const svgM = m![1].split(' ').map(Number);
    const ref = layerAffine(photo.bounds, photo.transform);
    for (let i = 0; i < 6; i++) expect(Math.abs(svgM[i] - ref[i])).toBeLessThan(1e-5);
    // a point p maps to c + t + R·S·(p − c) in both conventions
    const c = { x: photo.bounds.x + photo.bounds.w / 2, y: photo.bounds.y + photo.bounds.h / 2 };
    const p = { x: 3, y: 7 };
    const rad = (15 * Math.PI) / 180;
    const expX = c.x + 3 + Math.cos(rad) * 1.5 * (p.x - c.x) - Math.sin(rad) * 1 * (p.y - c.y);
    const expY = c.y + 2 + Math.sin(rad) * 1.5 * (p.x - c.x) + Math.cos(rad) * 1 * (p.y - c.y);
    const gx = svgM[0] * p.x + svgM[2] * p.y + svgM[4];
    const gy = svgM[1] * p.x + svgM[3] * p.y + svgM[5];
    expect(gx).toBeCloseTo(expX, 6);
    expect(gy).toBeCloseTo(expY, 6);
    const r = await exportSvg(doc, 'raster');
    expect(r.svg).toContain(`<g id="layer-photo" inkscape:groupmode="layer" inkscape:label="Photo" opacity="0.5"${attr}>`);
  });

  it('vector tint replaces explicit fills and sets the group fill; text uses the tint', async () => {
    const doc = makeDoc();
    doc.layers = doc.layers.map((l) =>
      l.id === 'shape' ? { ...l, tint: '#ff0000' } : l.id === 'title' ? { ...l, tint: '#abcdef' } : l,
    );
    const r = await exportSvg(doc, 'hybrid');
    expect(r.svg).toContain('fill="#ff0000"');
    expect(r.svg).not.toContain('#101010');
    expect(r.svg).toMatch(/<g id="layer-shape"[^>]*fill="#ff0000"/);
    expect(r.svg).toContain('fill="#abcdef"');
    expect(r.svg).not.toContain('#112233');
  });

  it('escapes layer names and text content', async () => {
    const doc = makeDoc();
    doc.layers = doc.layers.map((l) =>
      l.id === 'title' ? { ...l, name: 'a "<b>" & c', text: { ...l.text!, text: '<script>x</script>' } } : l,
    );
    const r = await exportSvg(doc, 'hybrid');
    expect(r.svg).toContain('inkscape:label="a &quot;&lt;b&gt;&quot; &amp; c"');
    expect(r.svg).toContain('&lt;script&gt;x&lt;/script&gt;');
    expect(r.svg).not.toContain('<script');
  });

  it('opacity is emitted only when below 1', async () => {
    const r = await exportSvg(makeDoc(), 'raster');
    expect(r.svg).toMatch(/<g id="layer-photo"[^>]*opacity="0.5"/);
    expect(r.svg).not.toMatch(/<g id="layer-bg"[^>]*opacity=/);
  });
});

describe('validateSvg rules (string-level, node)', () => {
  it('rejects scripts, on* handlers, javascript: and external references', () => {
    const bad = [
      '<svg><script>alert(1)</script></svg>',
      '<svg onload="x()"></svg>',
      '<svg><a href="javascript:alert(1)"/></svg>',
      '<svg><image href="https://evil.example/x.png"/></svg>',
      '<svg><path fill="url(https://evil.example/x)"/></svg>',
      '<svg><style>@import url(x.css)</style></svg>',
      '<!DOCTYPE svg [<!ENTITY e SYSTEM "file:///etc/passwd">]><svg/>',
      '<svg><foreignObject/></svg>',
    ];
    for (const s of bad) {
      expect(validateSvg(s, 'hybrid').ok, s).toBe(false);
    }
  });

  it('vector mode rejects <image> and data: payloads', () => {
    const png = 'data:image/png;base64,iVBORw0KGgo=';
    expect(validateSvg(`<svg><image href="${png}"/></svg>`, 'vector').ok).toBe(false);
    expect(validateSvg(`<svg><g><path d="M0 0Z"/></g><desc>${png}</desc></svg>`, 'vector').ok).toBe(false);
    expect(validateSvg('<svg><path d="M0 0Z" fill="#000"/></svg>', 'vector').ok).toBe(true);
  });

  it('raster/hybrid accept PNG data URIs but reject other data types', () => {
    const png = 'data:image/png;base64,iVBORw0KGgo=';
    expect(validateSvg(`<svg><image href="${png}"/></svg>`, 'raster').ok).toBe(true);
    expect(validateSvg('<svg><image href="data:image/svg+xml;base64,PHN2Zy8+"/></svg>', 'raster').ok).toBe(false);
  });

  it('flags disallowed elements and unbalanced tags', () => {
    expect(validateSvg('<svg><use href="#a"/></svg>', 'vector').problems.join(' ')).toContain('<use> is not allowed');
    expect(validateSvg('<svg><g><path d="M0 0Z"/></svg>', 'vector').ok).toBe(false);
  });
});
