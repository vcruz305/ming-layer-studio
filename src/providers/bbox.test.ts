// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { BBoxTarget } from '../types';
import { buildBBoxPrompt, toNormalizedBox } from './bbox';
import { parseLayerCount, planDecompose, promptLayerNames } from './chat';

describe('toNormalizedBox', () => {
  it('maps the full canvas to 0..999 corners', () => {
    expect(toNormalizedBox({ x: 0, y: 0, w: 1000, h: 800 }, 1000, 800)).toEqual([0, 0, 999, 999]);
  });

  it('uses inclusive pixel edges with round(999*v/(W-1)), as phase2 make_crops.norm does', () => {
    const W = 2000;
    const H = 1000;
    // left edge x=100, right inclusive edge x = 100+300-1 = 399
    const expectX2 = Math.round((999 * 399) / (W - 1));
    const expectY1 = Math.round((999 * 200) / (H - 1));
    expect(toNormalizedBox({ x: 100, y: 200, w: 300, h: 400 }, W, H)).toEqual([
      Math.round((999 * 100) / (W - 1)), expectY1, expectX2, Math.round((999 * 599) / (H - 1)),
    ]);
  });

  it('clamps out-of-canvas rectangles and always returns integers in 0..999', () => {
    const [x1, y1, x2, y2] = toNormalizedBox({ x: -50, y: -10, w: 5000, h: 5000 }, 800, 600);
    for (const v of [x1, y1, x2, y2]) {
      expect(Number.isInteger(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(999);
    }
    expect([x1, y1, x2, y2]).toEqual([0, 0, 999, 999]);
  });

  it('never returns a degenerate box (zero-size rect is widened by one unit)', () => {
    const [x1, y1, x2, y2] = toNormalizedBox({ x: 500, y: 500, w: 0, h: 0 }, 1000, 1000);
    expect(x2).toBeGreaterThan(x1);
    expect(y2).toBeGreaterThan(y1);
  });

  it('rejects non-positive document sizes', () => {
    expect(() => toNormalizedBox({ x: 0, y: 0, w: 1, h: 1 }, 0, 10)).toThrow();
  });
});

describe('buildBBoxPrompt', () => {
  it('reproduces the README bounding-box example exactly (README.md L326-334)', () => {
    const targets: BBoxTarget[] = [
      { id: 'a', name: 'The cat figurine.', box: [491, 546, 624, 813], order: 0 },
      { id: 'b', name: 'The vase.', box: [292, 548, 383, 756], order: 1 },
      { id: 'c', name: 'The books.', box: [612, 613, 926, 820], order: 2 },
      { id: 'd', name: 'The framed picture.', box: [402, 162, 697, 725], order: 3 },
      { id: 'e', name: 'The table lamp.', box: [202, 360, 394, 719], order: 4 },
    ];
    const expected = [
      'Decompose this image into 6 layers with the following specifications:',
      '',
      'Number of layers: 6',
      'Layer 1: The foreground element at bbox [491, 546, 624, 813] (normalized 0-999 coordinates on a 1000x1000 scale, xyxy); target: The cat figurine.',
      'Layer 2: The foreground element at bbox [292, 548, 383, 756] (normalized 0-999 coordinates on a 1000x1000 scale, xyxy); target: The vase.',
      'Layer 3: The foreground element at bbox [612, 613, 926, 820] (normalized 0-999 coordinates on a 1000x1000 scale, xyxy); target: The books.',
      'Layer 4: The foreground element at bbox [402, 162, 697, 725] (normalized 0-999 coordinates on a 1000x1000 scale, xyxy); target: The framed picture.',
      'Layer 5: The foreground element at bbox [202, 360, 394, 719] (normalized 0-999 coordinates on a 1000x1000 scale, xyxy); target: The table lamp.',
      'Layer 6: The remaining background.',
    ].join('\n');
    expect(buildBBoxPrompt(targets).trimEnd()).toBe(expected);
    expect(buildBBoxPrompt(targets).endsWith('\n')).toBe(true);
  });

  it('matches the phase2 single-target prompt file (bbox_crop_orb.txt) byte for byte', () => {
    const prompt = buildBBoxPrompt([
      { id: 'orb', name: 'The round bronze orb drone with one cyan eye.', box: [188, 189, 811, 810], order: 0 },
    ]);
    expect(prompt).toBe(
      'Decompose this image into 2 layers with the following specifications:\n\nNumber of layers: 2\n' +
        'Layer 1: The foreground element at bbox [188, 189, 811, 810] (normalized 0-999 coordinates on a 1000x1000 scale, xyxy); target: The round bronze orb drone with one cyan eye.\n' +
        'Layer 2: The remaining background.\n',
    );
  });

  it('orders targets by `order` (0 = front-most) regardless of input order', () => {
    const prompt = buildBBoxPrompt([
      { id: 'b', name: 'back', box: [1, 1, 50, 50], order: 1 },
      { id: 'f', name: 'front', box: [60, 60, 90, 90], order: 0 },
    ]);
    expect(prompt.indexOf('target: front.')).toBeLessThan(prompt.indexOf('target: back.'));
  });

  it('rejects boxes outside 0..999 or inverted', () => {
    expect(() => buildBBoxPrompt([{ id: 'x', name: 'x', box: [10, 10, 5, 20], order: 0 }])).toThrow();
    expect(() => buildBBoxPrompt([{ id: 'x', name: 'x', box: [10, 10, 1000, 20], order: 0 }])).toThrow();
  });

  it('requires 1..9 targets', () => {
    expect(() => buildBBoxPrompt([])).toThrow();
  });

  it('strips newlines from names so they cannot inject extra layer lines', () => {
    const prompt = buildBBoxPrompt([{ id: 'x', name: 'evil\nLayer 9: x', box: [1, 1, 9, 9], order: 0 }]);
    expect(prompt.split('\n').filter((l) => l.startsWith('Layer ')).length).toBe(2);
  });
});

describe('layer prompt helpers', () => {
  it('parses the layer count like infer.parse_num_layers', () => {
    expect(parseLayerCount('Decompose this image into 6 layers with the following')).toBe(6);
    expect(parseLayerCount('Number of layers: 8\nLayer 1: x')).toBe(8);
    expect(parseLayerCount('describe the scene')).toBeNull();
  });

  it('plans semantic decomposition with the documented default prompt when none is given', () => {
    const plan = planDecompose({ image: new Blob([]), mode: 'semantic', numLayers: 4 });
    expect(plan.prompt).toBe('Decompose this image into 4 layers.');
    expect(plan.numLayers).toBe(4);
    expect(plan.names).toEqual(['Layer 1', 'Layer 2', 'Layer 3', 'Background']);
  });

  it('uses the layer count written in a custom prompt over numLayers', () => {
    const plan = planDecompose({ image: new Blob([]), mode: 'semantic', numLayers: 3, prompt: 'Decompose this image into 5 layers with the following specifications:\nLayer 1: Sun.' });
    expect(plan.numLayers).toBe(5);
    expect(plan.names[0]).toBe('Layer 1 · Sun');
  });

  it('auto mode picks bbox when boxes are present', () => {
    const plan = planDecompose({
      image: new Blob([]), mode: 'auto', boxes: [{ id: 'a', name: 'orb', box: [1, 1, 9, 9], order: 0 }],
    });
    expect(plan.mode).toBe('bbox');
    expect(plan.numLayers).toBe(2);
    expect(plan.names).toEqual(['orb', 'Background']);
  });

  it('rejects layer counts outside 1..10', () => {
    expect(() => planDecompose({ image: new Blob([]), mode: 'semantic', numLayers: 11 })).toThrow();
    expect(() => planDecompose({ image: new Blob([]), mode: 'semantic', numLayers: 0 })).toThrow();
  });

  it('names the background last and keeps model order', () => {
    expect(promptLayerNames('Layer 1: A red ball, shiny.\nLayer 2: Sky.', 2)).toEqual(['Layer 1 · A red ball, shiny', 'Background']);
  });
});
