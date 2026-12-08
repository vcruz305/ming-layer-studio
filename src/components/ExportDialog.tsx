import { useEffect, useState } from 'react';
import { validateSvg, exportSvg } from '../export/svg';
import { downloadBlob } from '../export';
import type { SvgExportMode } from '../types';
import { useStudio } from '../state/store';
import { formatBytes, errorMessage } from './jobs';
import { slugify } from './filename';
import { Button, Modal, Notice, Spinner } from './ui';
import { useUi } from './ui-store';

const TITLES: Record<SvgExportMode, string> = {
  hybrid: 'Hybrid SVG',
  raster: 'Layered SVG (raster)',
  vector: 'Full vector SVG',
};

const DESCRIPTIONS: Record<SvgExportMode, string> = {
  hybrid: 'Recommended. Layers you traced become vector paths; photographic or textured layers stay as embedded images.',
  raster: 'Every layer embedded as a PNG at its position. Keeps the full look and the layer structure.',
  vector: 'Every layer as traced paths only. Smallest and fully scalable, but only for flat artwork.',
};

type State =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; svg: string; bytes: number; pathCount: number; imageCount: number; warnings: string[]; ok: boolean; problems: string[]; previewUrl: string };

export function ExportDialog() {
  const dialog = useUi((s) => s.dialog);
  const mode = useUi((s) => s.svgMode);
  const closeDialog = useUi((s) => s.closeDialog);
  const doc = useStudio((s) => s.doc);
  const open = dialog === 'export-svg' && doc !== null;
  const [state, setState] = useState<State>({ status: 'loading' });

  useEffect(() => {
    if (!open || !doc) return;
    let alive = true;
    let url: string | null = null;
    setState({ status: 'loading' });
    exportSvg(doc, mode)
      .then((result) => {
        if (!alive) return;
        const check = validateSvg(result.svg, mode);
        url = URL.createObjectURL(new Blob([result.svg], { type: 'image/svg+xml' }));
        setState({
          status: 'ready',
          svg: result.svg,
          bytes: result.bytes,
          pathCount: result.pathCount,
          imageCount: result.imageCount,
          warnings: result.warnings,
          ok: check.ok,
          problems: check.problems,
          previewUrl: url,
        });
      })
      .catch((e: unknown) => {
        if (alive) setState({ status: 'error', message: errorMessage(e) });
      });
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [open, doc, mode]);

  const ready = state.status === 'ready' ? state : null;

  return (
    <Modal
      open={open}
      onClose={closeDialog}
      title={`Export ${TITLES[mode]}`}
      width="max-w-2xl"
      footer={
        <>
          <Button variant="ghost" onClick={closeDialog}>
            Close
          </Button>
          <Button
            variant="primary"
            disabled={!ready || !ready.ok}
            onClick={() => {
              if (!ready || !doc) return;
              downloadBlob(new Blob([ready.svg], { type: 'image/svg+xml' }), `${slugify(doc.name)}-${mode}.svg`);
            }}
          >
            Download .svg
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="text-sm text-ink-300">{DESCRIPTIONS[mode]}</p>

        {mode === 'vector' && (
          <Notice tone="warn" title="Fidelity warning">
            Photographic and textured layers lose detail when traced. Use Hybrid SVG to keep them as images.
          </Notice>
        )}

        {state.status === 'loading' && (
          <div className="flex items-center gap-2 py-10 text-sm text-ink-400">
            <Spinner /> Building SVG…
          </div>
        )}

        {state.status === 'error' && (
          <Notice tone="error" title="Export failed">
            {state.message}
          </Notice>
        )}

        {ready && (
          <>
            <div className="checker flex max-h-72 items-center justify-center overflow-hidden rounded-md border border-ink-700 p-2">
              <img src={ready.previewUrl} alt="Preview of the exported SVG" className="max-h-64 max-w-full object-contain" />
            </div>

            <dl className="grid grid-cols-3 gap-2 text-center">
              <Stat label="File size" value={formatBytes(ready.bytes)} />
              <Stat label="Vector paths" value={String(ready.pathCount)} />
              <Stat label="Embedded images" value={String(ready.imageCount)} />
            </dl>

            {ready.warnings.length > 0 && (
              <Notice tone="warn" title={`${ready.warnings.length} warning${ready.warnings.length === 1 ? '' : 's'}`}>
                <ul className="list-disc pl-4">
                  {ready.warnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              </Notice>
            )}

            {!ready.ok && (
              <Notice tone="error" title="This file can’t be downloaded">
                <ul className="list-disc pl-4">
                  {ready.problems.map((p, i) => (
                    <li key={i}>{p}</li>
                  ))}
                </ul>
              </Notice>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-ink-700 bg-ink-900 px-2 py-2">
      <dd className="text-base font-semibold text-ink-50 tabular-nums">{value}</dd>
      <dt className="text-[11px] text-ink-400">{label}</dt>
    </div>
  );
}
