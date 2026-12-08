// Naming helpers shared by the export and persistence modules (owner A5).

export const APP_NAME = 'Ming Layer Studio';
export const APP_VERSION = '0.1.0';

/** Lowercase ascii slug for archive entry names, e.g. "Hair Highlight!" -> "hair-highlight". */
export function slugify(name: string, fallback = 'layer'): string {
  const s = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '');
  return s || fallback;
}

/** Keeps only [A-Za-z0-9._-] from the basename; never returns a dot-leading or empty name. */
export function safeFileName(name: string, fallback: string): string {
  const base = name.split(/[\\/]/).pop() ?? '';
  const s = base
    .normalize('NFKD')
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^[.-]+/, '')
    .slice(0, 120);
  return s || fallback;
}

/** Filename for browser downloads: strips path separators and control characters only. */
export function downloadFileName(name: string, fallback: string): string {
  // eslint-disable-next-line no-control-regex
  const s = name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').trim().slice(0, 200);
  return s || fallback;
}

export function pad(n: number, width: number): string {
  return String(n).padStart(width, '0');
}

export function xmlEscape(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** Finite number or fallback; keeps manifest/project numeric fields JSON-safe. */
export function finite(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}
