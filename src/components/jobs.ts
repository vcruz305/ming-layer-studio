// Runs async work as a store Job (status bar progress, cancel, error reporting).
import type { Job } from '../state/contract';
import { useStudio } from '../state/store';

const controllers = new Map<string, AbortController>();
let seq = 0;

export type JobResult<T> = { ok: true; value: T } | { ok: false; error: string; cancelled: boolean };

/** fn receives an AbortSignal and a progress reporter (0..1). Errors are captured, never thrown. */
export async function runJob<T>(
  kind: Job['kind'],
  label: string,
  fn: (signal: AbortSignal, progress: (p: number) => void) => Promise<T>,
): Promise<JobResult<T>> {
  const id = `${kind}-${Date.now().toString(36)}-${(seq++).toString(36)}`;
  const ac = new AbortController();
  controllers.set(id, ac);
  const t0 = performance.now();
  useStudio.getState().startJob({ id, kind, label, progress: 0 });
  try {
    // finishJob defaults done to true, so progress updates must say done:false explicitly.
    const value = await fn(ac.signal, (p) =>
      useStudio.getState().finishJob(id, { progress: Math.min(1, Math.max(0, p)), done: false }),
    );
    useStudio.getState().finishJob(id, { done: true, progress: 1, ms: Math.round(performance.now() - t0) });
    return { ok: true, value };
  } catch (e) {
    const cancelled = ac.signal.aborted;
    const error = cancelled ? 'Cancelled' : errorMessage(e);
    useStudio.getState().finishJob(id, { error, ms: Math.round(performance.now() - t0) });
    return { ok: false, error, cancelled };
  } finally {
    controllers.delete(id);
  }
}

export function cancelJob(id: string): void {
  controllers.get(id)?.abort();
}

export function errorMessage(e: unknown): string {
  if (e instanceof Error) return e.message || e.name;
  return String(e);
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}
