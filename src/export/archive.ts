// ZIP writer with a single enforcement point for the leak guard (owner A5).
import { zip, type AsyncZippable } from 'fflate';
import { assertArchiveClean, type GuardOptions } from './guard';

/** Archive paths we write: relative, forward slashes, no '.'/'..' segments, no absolute or drive paths. */
export function isSafeArchivePath(name: string): boolean {
  if (!name || name.length > 256) return false;
  if (name.startsWith('/') || name.includes('\\') || name.includes('\0') || /^[A-Za-z]:/.test(name)) return false;
  if (name.split('/').some((seg) => seg === '' || seg === '.' || seg === '..')) return false;
  return /^[A-Za-z0-9._/-]+$/.test(name);
}

export class ArchiveBuilder {
  private readonly entries = new Map<string, { data: Uint8Array; store: boolean }>();

  /** `store` = write without deflate (already-compressed images, and the ORA mimetype). */
  add(name: string, data: Uint8Array, store = false): void {
    if (!isSafeArchivePath(name)) throw new Error('Refusing unsafe archive path: ' + name);
    if (this.entries.has(name)) throw new Error('Duplicate archive entry: ' + name);
    this.entries.set(name, { data, store });
  }

  addText(name: string, text: string): void {
    this.add(name, new TextEncoder().encode(text), false);
  }

  names(): string[] {
    return [...this.entries.keys()];
  }

  /** Runs the leak guard over the exact bytes to be written, then deflates. */
  async build(guard: GuardOptions): Promise<Uint8Array> {
    const plain = new Map<string, Uint8Array>();
    for (const [name, e] of this.entries) plain.set(name, e.data);
    assertArchiveClean(plain, guard);

    const files: AsyncZippable = {};
    for (const [name, e] of this.entries) {
      files[name] = e.store ? [e.data, { level: 0 }] : e.data;
    }
    return new Promise<Uint8Array>((resolve, reject) => {
      zip(files, (err, out) => (err ? reject(err) : resolve(out)));
    });
  }
}
