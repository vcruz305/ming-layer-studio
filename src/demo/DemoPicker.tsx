import { useEffect, useState } from 'react';
import { docFromDemo } from '../state/importers';
import { useStudio } from '../state/store';
import type { DemoManifest } from '../types';
import { confirmReplace } from '../components/actions';
import { errorMessage } from '../components/jobs';
import { Button, Modal, Notice, Spinner, cx } from '../components/ui';
import { useUi } from '../components/ui-store';
import { demoAssetUrl, demoBaseUrl, loadDemoManifest, type ManifestResult } from './manifest';

const BASE = import.meta.env.BASE_URL;

/** Picks a precomputed demo. Loading one runs no model and contacts no server. */
export function DemoPicker() {
  const open = useUi((s) => s.dialog === 'demo');
  const closeDialog = useUi((s) => s.closeDialog);
  const [manifest, setManifest] = useState<ManifestResult | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const ac = new AbortController();
    setManifest(null);
    setError(null);
    loadDemoManifest(BASE, fetch, ac.signal).then((r) => {
      if (!ac.signal.aborted) setManifest(r);
    });
    return () => ac.abort();
  }, [open]);

  async function choose(d: DemoManifest) {
    if (busyId || !confirmReplace()) return;
    setBusyId(d.id);
    setError(null);
    try {
      const doc = await docFromDemo(d, demoBaseUrl(BASE, d.id));
      useStudio.getState().loadDoc(doc);
      useStudio.getState().setMode('edit');
      useUi.getState().closeDialog();
    } catch (e) {
      setError(`Could not load “${d.title}”. ${errorMessage(e)}`);
    } finally {
      setBusyId(null);
    }
  }

  const demos = manifest?.status === 'ok' ? manifest.demos : [];

  return (
    <Modal open={open} onClose={closeDialog} title="Try a demo" width="max-w-3xl">
      <div className="flex flex-col gap-4">
        <p className="text-sm text-ink-300">
          Precomputed with Ming on local hardware. Demo layers were produced ahead of time, so loading one starts no generation and contacts no model server.
        </p>

        {!manifest && (
          <div className="flex items-center justify-center gap-2 py-12 text-sm text-ink-400">
            <Spinner /> Loading demos…
          </div>
        )}

        {manifest?.status === 'missing' && (
          <Notice tone="info" title="Demos are not bundled in this build">
            The precomputed demo library is not included in this copy of the studio. You can still open your own image, or connect a local model to generate layers.
          </Notice>
        )}

        {manifest?.status === 'error' && (
          <Notice tone="error" title="Could not load the demo list">
            {manifest.message}
          </Notice>
        )}

        {manifest?.status === 'ok' && demos.length === 0 && <Notice tone="info">No demos are listed yet.</Notice>}

        {demos.length > 0 && (
          <ul className="grid gap-3 sm:grid-cols-2" aria-label="Demo projects">
            {demos.map((d) => (
              <li key={d.id}>
                <button
                  type="button"
                  disabled={busyId !== null}
                  onClick={() => choose(d)}
                  className={cx(
                    'group flex h-full w-full flex-col overflow-hidden rounded-lg border border-ink-600 bg-ink-900 text-left transition-colors',
                    'hover:border-accent/60 hover:bg-ink-850 focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:outline-none',
                    'disabled:cursor-wait disabled:opacity-70',
                  )}
                >
                  <span className="checker flex aspect-[4/3] w-full items-center justify-center overflow-hidden">
                    <img src={demoAssetUrl(BASE, d.id, d.thumbnail)} alt="" loading="lazy" className="h-full w-full object-contain" />
                  </span>
                  <span className="flex flex-1 flex-col gap-1.5 p-3">
                    <span className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-ink-50">{d.title}</span>
                      {busyId === d.id && <Spinner />}
                    </span>
                    <span className="text-xs text-ink-400">{d.description}</span>
                    <span className="mt-auto pt-2 text-[11px] font-medium text-accent">Precomputed with Ming on local hardware</span>
                    <span className="text-[11px] text-ink-500 tabular-nums">
                      {d.width} × {d.height} px · {d.layers.length} layers
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}

        {error && (
          <Notice tone="error" title="Demo failed to load">
            {error}
          </Notice>
        )}

        <div className="flex justify-end">
          <Button variant="ghost" onClick={closeDialog}>
            Cancel
          </Button>
        </div>
      </div>
    </Modal>
  );
}
