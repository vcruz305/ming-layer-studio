// Safe ZIP reader for untrusted input: name allow-list, entry/size caps, no extraction outside memory (owner A5).
import { unzipSync, type UnzipFileInfo } from 'fflate';
import { isSafeArchivePath } from '../export/archive';

export interface ReadLimits {
  maxBytes: number;    // total uncompressed bytes
  maxEntries: number;
}

export const PROJECT_LIMITS: ReadLimits = { maxBytes: 500 * 1024 * 1024, maxEntries: 2000 };

export class ArchiveReadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ArchiveReadError';
  }
}

/**
 * Decompresses only entries accepted by `allowName`. Rejects unsafe paths (zip-slip),
 * duplicate names, unexpected entries, and anything beyond the byte/entry caps.
 * Caps are checked both on the declared sizes (before inflating) and on the actual output.
 */
export function readArchiveSafe(
  bytes: Uint8Array,
  allowName: (name: string) => boolean,
  limits: ReadLimits,
): Map<string, Uint8Array> {
  const seen = new Set<string>();
  let declaredTotal = 0;

  const filter = (f: UnzipFileInfo): boolean => {
    if (seen.size >= limits.maxEntries) throw new ArchiveReadError('Too many entries in archive');
    if (!isSafeArchivePath(f.name)) throw new ArchiveReadError('Unsafe path in archive: ' + JSON.stringify(f.name));
    if (seen.has(f.name)) throw new ArchiveReadError('Duplicate entry in archive: ' + f.name);
    if (!allowName(f.name)) throw new ArchiveReadError('Unexpected entry in archive: ' + f.name);
    declaredTotal += f.originalSize;
    if (declaredTotal > limits.maxBytes) throw new ArchiveReadError('Archive too large when uncompressed');
    seen.add(f.name);
    return true;
  };

  let out: Record<string, Uint8Array>;
  try {
    out = unzipSync(bytes, { filter });
  } catch (err) {
    if (err instanceof ArchiveReadError) throw err;
    throw new ArchiveReadError('Not a valid ZIP archive');
  }

  const map = new Map<string, Uint8Array>();
  let actual = 0;
  for (const name of Object.keys(out)) {
    actual += out[name].length;
    if (actual > limits.maxBytes) throw new ArchiveReadError('Archive too large when uncompressed');
    map.set(name, out[name]);
  }
  return map;
}
