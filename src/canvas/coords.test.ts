import { describe, expect, it } from 'vitest';
import {
  clampZoom, clientToDoc, docToScreen, fitView, isInsideDoc, letterbox, screenToDoc, zoomAbout, ZOOM_MAX, ZOOM_MIN,
} from './coords';

const close = (a: number, b: number, eps = 1e-9) => expect(Math.abs(a - b)).toBeLessThan(eps);

describe('screen <-> doc mapping', () => {
  it('round-trips for arbitrary zoom and pan', () => {
    const views = [
      { zoom: 1, panX: 0, panY: 0 },
      { zoom: 0.37, panX: -210.5, panY: 44.25 },
      { zoom: 7.5, panX: 1000, panY: -3000 },
    ];
    const pts = [[0, 0], [123.4, 56.7], [-50, 900], [1e4, -1e4]];
    for (const v of views) {
      for (const [x, y] of pts) {
        const s = docToScreen(x, y, v);
        const d = screenToDoc(s.x, s.y, v);
        close(d.x, x);
        close(d.y, y);
      }
    }
  });

  it('maps doc corners to the expected viewport px', () => {
    const v = { zoom: 2, panX: 10, panY: 20 };
    expect(docToScreen(0, 0, v)).toEqual({ x: 10, y: 20 });
    expect(docToScreen(100, 50, v)).toEqual({ x: 210, y: 120 });
  });

  it('fitView letterboxes a wide doc vertically and centres it', () => {
    // 1000x500 doc in an 800x800 viewport, no padding: width-limited → zoom 0.8, bands top & bottom.
    const v = fitView(1000, 500, 800, 800, 0);
    close(v.zoom, 0.8);
    close(v.panX, 0);
    close(v.panY, 200);
    const tl = docToScreen(0, 0, v);
    const br = docToScreen(1000, 500, v);
    close(tl.y, 200);
    close(br.y, 600);
  });

  it('fitView letterboxes a tall doc horizontally', () => {
    const v = fitView(400, 1000, 800, 600, 0);
    close(v.zoom, 0.6);
    close(v.panX, (800 - 240) / 2);
    close(v.panY, 0);
  });

  it('fitView respects padding and keeps the doc centred', () => {
    const v = fitView(200, 100, 500, 400, 50);
    close(v.zoom, Math.min(400 / 200, 300 / 100));
    const c = docToScreen(100, 50, v);
    close(c.x, 250);
    close(c.y, 200);
  });

  it('letterbox reports scale and bands', () => {
    const lb = letterbox(200, 100, 400, 400);
    close(lb.scale, 2);
    close(lb.width, 400);
    close(lb.height, 200);
    close(lb.x, 0);
    close(lb.y, 100);
    expect(letterbox(0, 10, 100, 100).scale).toBe(1);
  });
});

describe('client rect → doc', () => {
  it('maps through the rendered (scaled, offset) rect exactly', () => {
    // Stage rendered at left 30, top 40, size 400x200 for a 1000x500 doc (zoom 0.4).
    const rect = { left: 30, top: 40, width: 400, height: 200 };
    const p = clientToDoc(30 + 100, 40 + 50, rect, 1000, 500);
    close(p.x, 250);
    close(p.y, 125);
  });

  it('returns the origin for an empty rect instead of dividing by zero', () => {
    expect(clientToDoc(5, 5, { left: 0, top: 0, width: 0, height: 0 }, 10, 10)).toEqual({ x: 0, y: 0 });
  });
});

describe('zoom helpers', () => {
  it('zoomAbout keeps the doc point under the cursor fixed', () => {
    const v = { zoom: 1.5, panX: 40, panY: -20 };
    const cursor = { x: 300, y: 220 };
    const before = screenToDoc(cursor.x, cursor.y, v);
    const z = zoomAbout(v, 3.2, cursor.x, cursor.y);
    const after = screenToDoc(cursor.x, cursor.y, z);
    close(after.x, before.x);
    close(after.y, before.y);
    expect(z.zoom).toBeCloseTo(3.2);
  });

  it('clamps zoom to the allowed range and rejects NaN', () => {
    expect(clampZoom(1e9)).toBe(ZOOM_MAX);
    expect(clampZoom(-4)).toBe(ZOOM_MIN);
    expect(clampZoom(Number.NaN)).toBe(1);
  });

  it('isInsideDoc is inclusive of the edges', () => {
    expect(isInsideDoc({ x: 0, y: 0 }, 10, 10)).toBe(true);
    expect(isInsideDoc({ x: 10, y: 10 }, 10, 10)).toBe(true);
    expect(isInsideDoc({ x: 10.1, y: 5 }, 10, 10)).toBe(false);
  });
});
