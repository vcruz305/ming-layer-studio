import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Layer, StudioDoc } from '../types';
import { IDENTITY } from '../types';

// Recording 2D context: enough surface for the compositor, and every call is kept in order.
type Call = [string, unknown[]];
function fakeCtx(calls: Call[]) {
  const rec = (name: string) => (...args: unknown[]) => { calls.push([name, args]); };
  const ctx = {
    globalAlpha: 1, fillStyle: '', font: '', textAlign: '', textBaseline: '', imageSmoothingEnabled: true,
    imageSmoothingQuality: 'low',
    save: rec('save'), restore: rec('restore'), translate: rec('translate'), rotate: rec('rotate'),
    scale: rec('scale'), setTransform: rec('setTransform'),
    drawImage: (...args: unknown[]) => { calls.push(['drawImage', [...args, ctx.globalAlpha]]); },
    fillRect: rec('fillRect'), fillText: rec('fillText'), putImageData: rec('putImageData'),
    measureText: (t: string) => ({ width: t.length * 5 }),
    getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: fakeBuffer.slice(0, w * h * 4) }),
  };
  return ctx;
}
let fakeBuffer = new Uint8ClampedArray(0);

function layer(id: string, extra: Partial<Layer> = {}): Layer {
  return {
    id, name: id, kind: 'upload', visible: true, locked: false, opacity: 1,
    bounds: { x: 10, y: 20, w: 100, h: 50 }, transform: { ...IDENTITY }, mode: 'raster',
    raster: { url: `img:${id}`, width: 200, height: 100 }, ...extra,
  };
}
const doc = (layers: Layer[]): StudioDoc => ({ id: 'r', name: 'r', width: 300, height: 200, layers, meta: { createdAt: 'x' } });

let calls: Call[] = [];

beforeEach(() => {
  calls = [];
  fakeBuffer = new Uint8ClampedArray([200, 100, 50, 255, 9, 9, 9, 0]);
  const ctx = fakeCtx(calls);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ctx as unknown as CanvasRenderingContext2D);
  vi.doMock('./images', async (orig) => ({
    ...(await orig<typeof import('./images')>()),
    loadImage: async (url: string) => ({ tag: 'img', url }) as unknown as HTMLImageElement,
  }));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.resetModules();
});

describe('colour helpers', () => {
  it('parseHexColor accepts #rgb and #rrggbb and rejects garbage', async () => {
    const { parseHexColor } = await import('./render');
    expect(parseHexColor('#ff8000')).toEqual([255, 128, 0]);
    expect(parseHexColor('0f0')).toEqual([0, 255, 0]);
    expect(parseHexColor('#zzz')).toBeNull();
    expect(parseHexColor('red')).toBeNull();
  });

  it('applyTint multiplies rgb by the tint and keeps alpha', async () => {
    const { applyTint } = await import('./render');
    const canvas = await applyTint({} as CanvasImageSource, 2, 1, '#ff8000');
    expect(canvas.width).toBe(2);
    const put = calls.find((c) => c[0] === 'putImageData')!;
    const out = (put[1][0] as { data: Uint8ClampedArray }).data;
    // 200·255/255, 100·128/255 ≈ 50, 50·0/255 = 0; alpha untouched; second pixel is transparent (alpha 0).
    expect(Array.from(out)).toEqual([200, 50, 0, 255, 9, 5, 0, 0]);
  });

  it('applyTint with an invalid colour returns the untinted copy', async () => {
    const { applyTint } = await import('./render');
    await applyTint({} as CanvasImageSource, 2, 1, 'not-a-colour');
    expect(calls.some((c) => c[0] === 'putImageData')).toBe(false);
  });
});

describe('renderDocToCanvas', () => {
  it('draws visible layers back-to-front at doc size × scale, skipping hidden ones', async () => {
    const { renderDocToCanvas } = await import('./render');
    const canvas = await renderDocToCanvas(doc([layer('back'), layer('hidden', { visible: false }), layer('front')]), { scale: 2 });
    expect(canvas.width).toBe(600);
    expect(canvas.height).toBe(400);
    const draws = calls.filter((c) => c[0] === 'drawImage').map((c) => (c[1][0] as { url: string }).url);
    expect(draws).toEqual(['img:back', 'img:front']);
    expect(calls[0]).toEqual(['setTransform', [2, 0, 0, 2, 0, 0]]);
  });

  it('honours only[] and background', async () => {
    const { renderDocToCanvas } = await import('./render');
    await renderDocToCanvas(doc([layer('a'), layer('b')]), { only: ['b'], background: '#000000' });
    const draws = calls.filter((c) => c[0] === 'drawImage').map((c) => (c[1][0] as { url: string }).url);
    expect(draws).toEqual(['img:b']);
    expect(calls.some((c) => c[0] === 'fillRect')).toBe(true);
  });

  it('applies opacity and the layer transform about the bounds centre, then draws at the bounds', async () => {
    const { renderDocToCanvas } = await import('./render');
    const l = layer('t', { opacity: 0.5, transform: { x: 4, y: 6, scaleX: 2, scaleY: 1, rotation: 90 } });
    await renderDocToCanvas(doc([l]));
    const names = calls.map((c) => c[0]);
    expect(names.slice(names.indexOf('save'), names.indexOf('restore') + 1)).toEqual(
      ['save', 'translate', 'rotate', 'scale', 'translate', 'drawImage', 'restore'],
    );
    const translates = calls.filter((c) => c[0] === 'translate').map((c) => c[1]);
    // centre = (10+50, 20+25) = (60, 45)
    expect(translates[0]).toEqual([64, 51]);
    expect(translates[1]).toEqual([-60, -45]);
    expect(calls.find((c) => c[0] === 'rotate')![1][0]).toBeCloseTo(Math.PI / 2);
    const draw = calls.find((c) => c[0] === 'drawImage')![1];
    expect(draw.slice(1, 5)).toEqual([10, 20, 100, 50]);
    expect(draw[5]).toBe(0.5); // globalAlpha in effect while drawing
  });

  it('draws text layers with fillText, aligned and split on newlines', async () => {
    const { renderDocToCanvas } = await import('./render');
    const t: Layer = layer('txt', {
      mode: 'text', raster: undefined,
      text: { text: 'Hi\nthere', fontFamily: 'Inter', fontSize: 20, fontWeight: 700, color: '#fff', align: 'right', letterSpacing: 1 },
    });
    await renderDocToCanvas(doc([t]));
    const texts = calls.filter((c) => c[0] === 'fillText').map((c) => c[1]);
    expect(texts).toHaveLength(2);
    // right-aligned: x = bounds.x + bounds.w - measuredWidth ; "Hi" = 2 chars * 5 px.
    // The mock has no font metrics, so ascent = 0.8·size and half-leading = (1.2·size − size)/2 = 2 px:
    // baseline = top + half-leading + ascent = y + 18 (line 1), y + 24 + 18 (line 2).
    expect(texts[0]).toEqual(['Hi', 10 + 100 - 10, 20 + 18]);
    expect(texts[1]).toEqual(['there', 10 + 100 - 25, 20 + 24 + 18]);
  });

  it('draws vector layers via an SVG image and falls back to raster when vector data is missing', async () => {
    const { renderDocToCanvas } = await import('./render');
    // A vector layer with markup needs an SVG <img> load (not performed by jsdom), so only the fallback is checked.
    const noVec: Layer = layer('nv', { mode: 'vector' });
    await renderDocToCanvas(doc([noVec]));
    const draws = calls.filter((c) => c[0] === 'drawImage').map((c) => (c[1][0] as { url: string }).url);
    expect(draws).toEqual(['img:nv']);
  });
});
