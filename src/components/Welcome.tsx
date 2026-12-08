import { useState, type DragEvent } from 'react';
import { Button, Notice, Spinner, cx } from './ui';
import { Icon } from './icons';
import { LogoMark } from './icons';
import { AFFILIATION_NOTICE, DESIGN_MODEL, DESIGN_MODEL_URL, LAYER_MODEL, LAYER_MODEL_URL, LICENSE_NOTICE, PROJECT_NAME, TAGLINE } from './links';
import { ACCEPTED_IMAGE_ACCEPT, openImageFile, pickFile } from './actions';
import { useUi } from './ui-store';

/** Empty state: hero, the two entry points, and image upload. Shown until a project is open. */
export function Welcome() {
  const openDialog = useUi((s) => s.openDialog);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handle(file: File | null | undefined) {
    if (!file) return;
    setBusy(true);
    setError(null);
    const problem = await openImageFile(file);
    setBusy(false);
    if (problem) setError(problem);
  }

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    void handle(e.dataTransfer.files[0]);
  };

  return (
    <div className="absolute inset-0 overflow-y-auto">
      <div className="mx-auto flex min-h-full w-full max-w-2xl flex-col items-center justify-center px-6 py-10 text-center">
        <LogoMark className="h-16 w-16" />
        <h1 className="mt-5 text-3xl font-semibold tracking-tight text-ink-50 sm:text-4xl">{PROJECT_NAME}</h1>
        <p className="mt-2 text-lg font-medium text-accent">{TAGLINE}</p>
        <p className="mt-4 max-w-xl text-sm text-ink-300">
          Split an image into editable layers, trace them into clean SVG, and export files for any editor. The models run on your own hardware.
        </p>

        <div className="mt-8 grid w-full gap-3 sm:grid-cols-2">
          <Button size="lg" variant="primary" onClick={() => openDialog('demo')}>
            <Icon name="sparkle" /> Try Demo — No Setup Required
          </Button>
          <Button size="lg" variant="secondary" onClick={() => openDialog('connection')}>
            <Icon name="plug" /> Connect Your Local AI
          </Button>
        </div>
        <p className="mt-2 text-xs text-ink-500">Demos are precomputed with Ming on local hardware. Nothing is generated live.</p>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          className={cx(
            'mt-8 flex w-full flex-col items-center gap-3 rounded-xl border-2 border-dashed p-6 transition-colors',
            dragging ? 'border-accent bg-accent/10' : 'border-ink-600 bg-ink-850/60',
          )}
        >
          <Icon name="upload" className="h-6 w-6 text-ink-400" />
          <p className="text-sm text-ink-200">Drop an image here to decompose it</p>
          <Button
            variant="secondary"
            size="sm"
            disabled={busy}
            onClick={async () => handle(await pickFile(ACCEPTED_IMAGE_ACCEPT))}
          >
            {busy ? <Spinner /> : <Icon name="image" />} Open image…
          </Button>
          <p className="text-xs text-ink-500">PNG, JPG or WebP, up to 25 MB. The image stays in your browser.</p>
          {error && (
            <Notice tone="error" className="w-full text-left">
              {error}
            </Notice>
          )}
        </div>

        <footer className="mt-10 flex flex-col items-center gap-1 text-xs text-ink-500">
          <p>{AFFILIATION_NOTICE}</p>
          <p>
            Models:{' '}
            <a className="text-ink-300 underline-offset-2 hover:underline" href={DESIGN_MODEL_URL} target="_blank" rel="noreferrer">
              {DESIGN_MODEL}
            </a>{' '}
            ·{' '}
            <a className="text-ink-300 underline-offset-2 hover:underline" href={LAYER_MODEL_URL} target="_blank" rel="noreferrer">
              {LAYER_MODEL}
            </a>
          </p>
          <p>{LICENSE_NOTICE}</p>
        </footer>
      </div>
    </div>
  );
}
