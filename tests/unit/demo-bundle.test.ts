// Bundled demo library (public/demos): the default showcase, its layer files and the size budget.
// Guards against a stale index, a missing layer file, or the removed 'character' demo coming back.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// jsdom gives import.meta.url an http origin, so resolve from the repo root (vitest runs there).
const DEMOS = resolve(process.cwd(), 'public/demos') + '/';

type Entry = { id: string; title: string; width: number; height: number; source: string; composite?: string;
  thumbnail: string; layers: { name: string; file: string; x: number; y: number; w: number; h: number }[] };

const index = JSON.parse(readFileSync(DEMOS + 'index.json', 'utf8')) as { demos: Entry[] };

function dirBytes(dir: string): number {
  let total = 0;
  for (const name of readdirSync(dir)) {
    const p = dir + name;
    total += statSync(p).isDirectory() ? dirBytes(p + '/') : statSync(p).size;
  }
  return total;
}

describe('bundled demo library', () => {
  it('lists western-set first as the default showcase, and no removed demo', () => {
    expect(index.demos.map((d) => d.id)).toEqual(['western-set', 'product-ad', 'retro-scene']);
    expect(index.demos.some((d) => d.id === 'character')).toBe(false);
    expect(existsSync(DEMOS + 'character')).toBe(false);
  });

  it('western-set has 7 back-to-front layers whose files exist and match the document size', () => {
    const d = index.demos[0];
    const manifest = JSON.parse(readFileSync(DEMOS + 'western-set/manifest.json', 'utf8')) as Entry;
    expect(manifest.id).toBe('western-set');
    expect(manifest.title).toBe('Painted set (photoreal)');
    expect(manifest.layers).toHaveLength(7);
    expect(d.layers.map((l) => l.name)).toEqual(manifest.layers.map((l) => l.name));
    expect(manifest.layers[manifest.layers.length - 1].name).toBe('Leather hat');
    for (const l of manifest.layers) {
      expect(existsSync(DEMOS + 'western-set/' + l.file), l.file).toBe(true);
      expect(l.x).toBe(0);
      expect(l.y).toBe(0);
      expect(l.w).toBe(manifest.width);
      expect(l.h).toBe(manifest.height);
    }
    expect(existsSync(DEMOS + 'western-set/' + manifest.source)).toBe(true);
    expect(existsSync(DEMOS + 'western-set/' + manifest.thumbnail)).toBe(true);
  });

  it('western-set stays under the 6 MB bundle budget', () => {
    expect(dirBytes(DEMOS + 'western-set/')).toBeLessThan(6 * 1024 * 1024);
  });
});
