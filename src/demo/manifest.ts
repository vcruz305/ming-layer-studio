import type { DemoManifest } from '../types';

export type ManifestResult =
  | { status: 'ok'; demos: DemoManifest[] }
  | { status: 'missing' }
  | { status: 'error'; message: string };

/** Base URL with exactly one trailing slash (import.meta.env.BASE_URL is '/x/' but be tolerant of '/x'). */
export function withSlash(base: string): string {
  return base.endsWith('/') ? base : `${base}/`;
}

/** Directory for one demo bundle: <base>demos/<id>/ (base = import.meta.env.BASE_URL). */
export function demoBaseUrl(base: string, id: string): string {
  return `${withSlash(base)}demos/${id}/`;
}

/** Asset URL inside a demo bundle. */
export function demoAssetUrl(base: string, id: string, file: string): string {
  return `${demoBaseUrl(base, id)}${file}`;
}

function isDemoManifest(d: unknown): d is DemoManifest {
  if (!d || typeof d !== 'object') return false;
  const o = d as Record<string, unknown>;
  return (
    typeof o.id === 'string' &&
    /^[a-z0-9-]+$/.test(o.id) &&
    typeof o.title === 'string' &&
    typeof o.description === 'string' &&
    typeof o.source === 'string' &&
    typeof o.thumbnail === 'string' &&
    typeof o.width === 'number' &&
    typeof o.height === 'number' &&
    Array.isArray(o.layers)
  );
}

/** Pure parser for public/demos/index.json. Returns null when the top-level shape is wrong; skips malformed entries. */
export function parseDemoIndex(json: unknown): DemoManifest[] | null {
  if (!json || typeof json !== 'object') return null;
  const demos = (json as { demos?: unknown }).demos;
  if (!Array.isArray(demos)) return null;
  return demos.filter(isDemoManifest);
}

/** Loads <base>demos/index.json. A 404 means the demos were not bundled (not an error). */
export async function loadDemoManifest(base: string, fetchImpl: typeof fetch = fetch, signal?: AbortSignal): Promise<ManifestResult> {
  let res: Response;
  try {
    res = await fetchImpl(`${withSlash(base)}demos/index.json`, { signal, cache: 'no-cache' });
  } catch {
    if (signal?.aborted) return { status: 'error', message: 'Cancelled.' };
    return { status: 'error', message: 'Could not reach the demo index.' };
  }
  if (res.status === 404) return { status: 'missing' };
  if (!res.ok) return { status: 'error', message: `The demo index returned HTTP ${res.status}.` };
  // Static hosts and dev servers often answer unknown paths with the app shell (HTML, 200). That means "not bundled".
  if ((res.headers.get('content-type') ?? '').includes('text/html')) return { status: 'missing' };
  let json: unknown;
  try {
    json = await res.json();
  } catch {
    return { status: 'error', message: 'The demo index is not valid JSON.' };
  }
  const demos = parseDemoIndex(json);
  if (!demos) return { status: 'error', message: 'The demo index has an unexpected format.' };
  return { status: 'ok', demos };
}
