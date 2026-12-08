import { useStudio } from '../state/store';
import { Icon } from './icons';
import { cancelJob } from './jobs';
import { Button, IconButton, cx } from './ui';
import { useNow } from './hooks';
import { fitActiveViewport, zoomBy } from './viewport';
import { elapsedSeconds } from './panels/shared';
import { PrecomputedBadge, useIsDemo } from './PrecomputedBadge';

export function StatusBar() {
  const doc = useStudio((s) => s.doc);
  const view = useStudio((s) => s.view);
  const setView = useStudio((s) => s.setView);
  const jobs = useStudio((s) => s.jobs);
  const isDemo = useIsDemo();
  const current = jobs.filter((j) => !j.done && !j.error).at(-1);
  const last = jobs.at(-1);
  const now = useNow(!!current);

  const exploded = view.exploded > 0;
  const zoomPct = Math.round(view.zoom * 100);
  const working = doc?.meta.decomposition?.workingSize ?? (doc?.meta.generation ? [doc.meta.generation.width, doc.meta.generation.height] : undefined);

  return (
    <footer className="flex h-10 shrink-0 items-center gap-3 overflow-x-auto border-t border-ink-700 bg-ink-850 px-3 text-xs text-ink-300">
      <div className="flex shrink-0 items-center gap-1">
        <IconButton label="Zoom out" icon="zoomOut" disabled={!doc} onClick={() => zoomBy(1 / 1.25)} />
        <span className="w-12 text-center font-medium text-ink-200 tabular-nums" aria-live="polite" aria-label="Zoom level">
          {zoomPct}%
        </span>
        <IconButton label="Zoom in" icon="zoomIn" disabled={!doc} onClick={() => zoomBy(1.25)} />
        <Button size="sm" variant="ghost" disabled={!doc} onClick={() => fitActiveViewport()} title="Fit to view (0)">
          <Icon name="fit" /> Fit
        </Button>
      </div>

      {doc && (
        <div className="hidden shrink-0 items-center gap-3 border-l border-ink-700 pl-3 tabular-nums lg:flex">
          {isDemo && <PrecomputedBadge />}
          <span title="Document size">
            {doc.width} × {doc.height} px
          </span>
          {working && (
            <span title={isDemo ? 'Working size the demo was precomputed at' : 'Model working size'} className="text-ink-400">
              working {working[0]} × {working[1]}
            </span>
          )}
        </div>
      )}

      <div className="mx-auto flex shrink-0 items-center gap-3">
        <button
          type="button"
          aria-pressed={exploded}
          disabled={!doc}
          onClick={() => setView({ exploded: exploded ? 0 : 1 })}
          title="Explode view (E)"
          className={cx(
            'inline-flex h-7 items-center gap-1.5 rounded-md border px-2.5 font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40',
            exploded ? 'border-accent/60 bg-accent/15 text-accent' : 'border-ink-600 bg-ink-800 text-ink-200 hover:border-ink-500',
          )}
        >
          <Icon name="explode" className="h-3.5 w-3.5" /> Explode
        </button>
        <label className="flex items-center gap-2">
          <span className="sr-only">Explode amount</span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            disabled={!doc}
            value={view.exploded}
            aria-label="Explode amount"
            aria-valuetext={`${Math.round(view.exploded * 100)}% exploded`}
            onChange={(e) => setView({ exploded: Number(e.target.value) })}
            className="h-1.5 w-20 cursor-pointer accent-accent sm:w-28 disabled:cursor-not-allowed disabled:opacity-40"
          />
        </label>
        <button
          type="button"
          aria-pressed={view.showSource}
          disabled={!doc?.source}
          onClick={() => setView({ showSource: !view.showSource })}
          title="Compare with the original source image"
          className={cx(
            'inline-flex h-7 items-center gap-1.5 rounded-md border px-2.5 font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40',
            view.showSource ? 'border-violet/60 bg-violet/15 text-violet-200' : 'border-ink-600 bg-ink-800 text-ink-200 hover:border-ink-500',
          )}
        >
          <Icon name="compare" className="h-3.5 w-3.5" /> Compare source
        </button>
      </div>

      <div className="ml-auto flex min-w-0 shrink-0 items-center gap-2" role="status" aria-live="polite">
        {current ? (
          <>
            <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-violet-soft" aria-hidden="true" />
            <span className="max-w-[16rem] truncate text-ink-200">{current.label}</span>
            <span className="tabular-nums text-ink-400">{elapsedSeconds(current.startedAt, now)} s</span>
            {current.progress !== undefined && current.progress > 0 && (
              <span className="h-1 w-20 overflow-hidden rounded-full bg-ink-700" aria-hidden="true">
                <span className="block h-full bg-accent transition-[width]" style={{ width: `${Math.round(current.progress * 100)}%` }} />
              </span>
            )}
            <Button size="sm" variant="ghost" onClick={() => cancelJob(current.id)}>
              Cancel
            </Button>
          </>
        ) : last?.error ? (
          <span className="flex min-w-0 items-center gap-1.5 text-red-300" title={last.error}>
            <Icon name="alert" className="h-3.5 w-3.5 shrink-0" />
            <span className="max-w-[24rem] truncate">{last.label}: {last.error}</span>
          </span>
        ) : last?.done ? (
          <span className="flex min-w-0 items-center gap-1.5 text-ink-400">
            <Icon name="check" className="h-3.5 w-3.5 shrink-0 text-accent" />
            <span className="truncate">{last.label} — done</span>
            {last.ms !== undefined ? <span className="tabular-nums">· {(last.ms / 1000).toFixed(1)} s</span> : null}
          </span>
        ) : (
          <span className="text-ink-500">Ready</span>
        )}
      </div>
    </footer>
  );
}
