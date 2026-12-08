// Zip-slip / symlink corpus for project load (owner A6). Feeds tests/fixtures/malicious-project/*.mlsproj
// through loadProject() (A5, src/export/index.ts). Hostile archives must be REJECTED or must load with every
// entry confined to the archive (no traversal, no absolute/drive paths, no symlinks materialised, sane ids).
// Skips while the module is absent.
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CORPUS = path.resolve(HERE, '../fixtures/malicious-project');
// MLS_PROJECT_MODULE (absolute path) lets the harness be validated against a stub; default is the real module.
const EXPORT_MODULE = process.env.MLS_PROJECT_MODULE ?? '../../src/export/index.ts';

type StudioDocLike = { id?: string; layers?: { id?: string; raster?: { url?: string } }[] };
type LoadProject = (file: Blob) => Promise<StudioDocLike>;

async function loadLoader(): Promise<{ fn: LoadProject | null; reason: string }> {
  try {
    const mod = (await import(/* @vite-ignore */ EXPORT_MODULE)) as { loadProject?: LoadProject };
    if (typeof mod.loadProject !== 'function') return { fn: null, reason: 'loadProject export missing' };
    return { fn: mod.loadProject, reason: '' };
  } catch (e) {
    return { fn: null, reason: `src/export/index.ts not present yet (A5 deliverable): ${(e as Error).message.split('\n')[0]}` };
  }
}

const { fn: loadProject, reason: skipReason } = await loadLoader();
if (!loadProject) console.warn(`[project-zip-corpus] SKIPPED: ${skipReason}`);

const files = readdirSync(CORPUS).filter((f) => f.endsWith('.mlsproj'));
const hostile = files.filter((f) => !f.startsWith('benign-'));
const benign = files.filter((f) => f.startsWith('benign-'));
const SAFE_ID = /^[a-z0-9-]+$/;
/** Structurally invalid archives that must be rejected (not loaded as an empty project). */
const MUST_REJECT = /^(08|09)-/;
/** Path-trick archives: the loader must name the unsafe path, not fall through to another error. */
const EXPECTED_REASON: [RegExp, RegExp][] = [
  [/^0[1-4]-|^06-/, /Unsafe path/i],
  // 07: NUL byte splits the '..' segment, so it is not a traversal segment; the allow-list rejects it instead.
  [/^07-/, /Unsafe path|Unexpected entry/i],
  [/^08-/, /not valid JSON/i],
  [/^09-/, /project\.json is missing/i],
];

function bytesToBlob(name: string): Blob {
  return new Blob([new Uint8Array(readFileSync(path.join(CORPUS, name)))]);
}

describe.skipIf(!loadProject)('loadProject vs hostile .mlsproj corpus', () => {
  it('corpus is present (>= 8 hostile archives)', () => {
    expect(hostile.length).toBeGreaterThanOrEqual(8);
  });

  for (const f of hostile) {
    it(`rejects or confines ${f}`, async () => {
      let doc: StudioDocLike | null = null;
      let rejected = false;
      let message = '';
      try {
        doc = await loadProject!(bytesToBlob(f));
      } catch (e) {
        rejected = true;
        message = (e as Error).message;
      }
      // Each hostile archive carries a VALID project.json, so the rejection must come from the hostile entry itself.
      // A generic rejection (e.g. "Unexpected entry: manifest.json") would make this test vacuous.
      const want = EXPECTED_REASON.find(([re]) => re.test(f));
      if (want) {
        expect(rejected, `${f}: hostile entry was loaded`).toBe(true);
        expect(message, `${f}: rejected for the wrong reason`).toMatch(want[1]);
        return;
      }
      // Malformed (08) and missing project.json (09) are structural errors: must be rejected, not "loaded empty".
      if (MUST_REJECT.test(f)) {
        expect(rejected, `${f}: structurally invalid archive was loaded`).toBe(true);
        return;
      }
      if (rejected) return; // fail-closed is acceptable for the remaining cases
      expect(doc, `${f}: loader returned nothing`).toBeTruthy();
      // A loaded doc must not carry traversal / absolute paths in any id or URL.
      for (const layer of doc!.layers ?? []) {
        expect(layer.id ?? '', `${f}: layer id`).toMatch(SAFE_ID);
        const url = layer.raster?.url ?? '';
        expect(url, `${f}: layer url escapes the archive`).not.toMatch(/\.\.|^\/|^[a-zA-Z]:|\\|\0/);
      }
      expect(doc!.id ?? '', `${f}: doc id`).toMatch(SAFE_ID);
    });
  }

  for (const f of benign) {
    it(`loads benign control ${f}`, async () => {
      const doc = await loadProject!(bytesToBlob(f));
      expect(doc).toBeTruthy();
      expect(doc.id ?? '').toMatch(SAFE_ID);
    });
  }
});
