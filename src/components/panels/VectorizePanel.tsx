import { useState } from 'react';
import { useStudio } from '../../state/store';
import { PRESETS, vectorizeLayer } from '../../vectorization';
import type { Layer, VectorPreset } from '../../types';
import { runJob, cancelJob, formatBytes } from '../jobs';
import { Icon } from '../icons';
import { useUi, type ParamValue } from '../ui-store';
import { Button, Checkbox, Field, INPUT_CLASS, Notice, NumberInput, Segmented, SectionTitle, SELECT_CLASS, Spinner, cx } from '../ui';

const PRESET_ORDER: VectorPreset[] = ['logo', 'flat', 'pixel', 'detailed', 'photo'];
const VECTORIZE_LABEL = 'Vectorizing layer';
const BATCH_LABEL = 'Vectorizing visible layers';

function humanize(key: string): string {
  return key.replace(/([A-Z])/g, ' $1').replace(/[_-]+/g, ' ').replace(/^./, (c) => c.toUpperCase()).trim();
}

export function VectorizePanel() {
  const doc = useStudio((s) => s.doc);
  const selectedId = useStudio((s) => s.selectedId);
  const updateLayer = useStudio((s) => s.updateLayer);
  const form = useUi((s) => s.vectorize);
  const patch = useUi((s) => s.patchVectorize);
  const activeJob = useStudio((s) => s.jobs.find((j) => j.kind === 'vectorize' && !j.done && !j.error));
  const [error, setError] = useState<string | null>(null);

  const rasterLayers = doc ? doc.layers.filter((l) => l.kind !== 'text' && l.mode !== 'text' && !!l.raster) : [];
  const layer: Layer | undefined =
    rasterLayers.find((l) => l.id === form.layerId) ?? rasterLayers.find((l) => l.id === selectedId) ?? rasterLayers[0];
  const preset = PRESETS[form.preset];
  const params: Record<string, ParamValue> = form.params ?? preset.params;
  const busy = !!activeJob;
  const visibleCount = rasterLayers.filter((l) => l.visible).length;

  async function vectorizeOne(target: Layer) {
    setError(null);
    const outcome = await runJob('vectorize', VECTORIZE_LABEL, (signal) => vectorizeLayer(target, form.preset, params, signal));
    if (outcome.ok) {
      useStudio.getState().updateLayer(target.id, { vector: outcome.value, mode: 'vector' });
    } else if (!outcome.cancelled) {
      setError(outcome.error);
    }
  }

  async function vectorizeVisible() {
    const targets = rasterLayers.filter((l) => l.visible);
    if (targets.length === 0) return;
    setError(null);
    const outcome = await runJob('vectorize', BATCH_LABEL, async (signal, progress) => {
      const store = useStudio.getState();
      store.beginGesture();
      try {
        for (let i = 0; i < targets.length; i++) {
          const v = await vectorizeLayer(targets[i], form.preset, params, signal);
          useStudio.getState().updateLayer(targets[i].id, { vector: v, mode: 'vector' });
          progress((i + 1) / targets.length);
        }
      } finally {
        useStudio.getState().endGesture();
      }
    });
    if (!outcome.ok && !outcome.cancelled) setError(outcome.error);
  }

  if (!doc) {
    return <Notice tone="info" title="No project open">Open an image or a demo, then vectorize its layers.</Notice>;
  }
  if (rasterLayers.length === 0) {
    return <Notice tone="info" title="No raster layers">Vectorization works on image layers. Decompose an image or use the Layers panel to add one.</Notice>;
  }

  const w = layer?.bounds.w ?? 1;
  const h = layer?.bounds.h ?? 1;

  return (
    <div className="flex flex-col gap-5">
      <Field label="Layer">
        <select
          className={SELECT_CLASS}
          value={layer?.id ?? ''}
          disabled={busy}
          onChange={(e) => patch({ layerId: e.target.value, params: form.params })}
        >
          {rasterLayers.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
              {l.vector ? ' (vectorized)' : ''}
            </option>
          ))}
        </select>
      </Field>

      <Field label="Preset" hint={preset.description}>
        <select
          className={SELECT_CLASS}
          value={form.preset}
          disabled={busy}
          onChange={(e) => patch({ preset: e.target.value as VectorPreset, params: null })}
        >
          {PRESET_ORDER.map((p) => (
            <option key={p} value={p}>
              {PRESETS[p].label}
            </option>
          ))}
        </select>
      </Field>

      <section aria-labelledby="vec-settings" className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h3 id="vec-settings" className="text-[11px] font-semibold tracking-wider text-ink-400 uppercase">
            Settings
          </h3>
          <button
            type="button"
            className="text-xs text-ink-400 underline-offset-2 hover:text-ink-200 hover:underline disabled:opacity-40"
            disabled={form.params === null || busy}
            onClick={() => patch({ params: null })}
          >
            Reset to preset
          </button>
        </div>
        {Object.entries(preset.params).map(([key, def]) => {
          const current = params[key] ?? def;
          if (typeof def === 'boolean') {
            return (
              <Checkbox
                key={key}
                label={humanize(key)}
                checked={Boolean(current)}
                disabled={busy}
                onChange={(e) => patch({ params: { ...params, [key]: e.target.checked } })}
              />
            );
          }
          if (typeof def === 'number') {
            return (
              <Field key={key} label={humanize(key)} hint={`Default ${def}`}>
                <NumberInput
                  value={Number(current)}
                  step={Number.isInteger(def) ? 1 : 0.01}
                  disabled={busy}
                  onCommit={(v) => patch({ params: { ...params, [key]: v } })}
                />
              </Field>
            );
          }
          return (
            <Field key={key} label={humanize(key)} hint={`Default ${def}`}>
              <input
                className={INPUT_CLASS}
                value={String(current)}
                disabled={busy}
                onChange={(e) => patch({ params: { ...params, [key]: e.target.value } })}
              />
            </Field>
          );
        })}
      </section>

      <div className="flex flex-col gap-2">
        {busy && activeJob ? (
          <Button variant="ghost" onClick={() => cancelJob(activeJob.id)}>
            <Spinner />
            {activeJob.label}
            {activeJob.progress !== undefined && activeJob.progress > 0 ? ` · ${Math.round(activeJob.progress * 100)}%` : ''} (cancel)
          </Button>
        ) : (
          <>
            <Button variant="primary" disabled={!layer} onClick={() => layer && vectorizeOne(layer)}>
              <Icon name="vector" /> Vectorize {layer?.name ?? 'layer'}
            </Button>
            <Button disabled={visibleCount === 0} onClick={vectorizeVisible}>
              <Icon name="layers" /> Vectorize all visible ({visibleCount})
            </Button>
          </>
        )}
      </div>

      {error && (
        <Notice tone="error" title="Vectorization failed">
          {error}
        </Notice>
      )}

      {layer && layer.raster && (
        <section aria-labelledby="vec-preview" className="flex flex-col gap-2">
          <SectionTitle>
            <span id="vec-preview">Preview</span>
          </SectionTitle>
          <div className="grid grid-cols-2 gap-2">
            <figure className="flex min-w-0 flex-col gap-1">
              <figcaption className="text-[11px] text-ink-400">Raster</figcaption>
              <div className="checker overflow-hidden rounded-md border border-ink-700" style={{ aspectRatio: `${w} / ${h}` }}>
                <img src={layer.raster.url} alt={`${layer.name}, raster`} className="h-full w-full object-contain" />
              </div>
            </figure>
            <figure className="flex min-w-0 flex-col gap-1">
              <figcaption className="text-[11px] text-ink-400">Vector</figcaption>
              <div className="checker overflow-hidden rounded-md border border-ink-700" style={{ aspectRatio: `${w} / ${h}` }}>
                {layer.vector ? (
                  <svg
                    viewBox={`0 0 ${w} ${h}`}
                    role="img"
                    aria-label={`${layer.name}, vector`}
                    className="h-full w-full"
                    // Markup is sanitized upstream (vectorizeLayer -> sanitizeSvgMarkup); never render unsanitized strings here.
                    dangerouslySetInnerHTML={{ __html: layer.vector.markup }}
                  />
                ) : (
                  <div className="flex h-full items-center justify-center p-3 text-center text-xs text-ink-500">Not vectorized yet</div>
                )}
              </div>
            </figure>
          </div>
          {layer.vector ? (
            <p className="text-xs text-ink-400 tabular-nums">
              {Math.round(layer.vector.ms)} ms · {layer.vector.pathCount} paths · {formatBytes(layer.vector.bytes)}
            </p>
          ) : null}
          <Segmented<Layer['mode']>
            label={`Render mode for ${layer.name}`}
            value={layer.mode === 'vector' ? 'vector' : 'raster'}
            className="w-full"
            onChange={(m) => updateLayer(layer.id, { mode: m })}
            options={[
              { value: 'raster', label: 'Raster' },
              { value: 'vector', label: 'Vector', disabled: !layer.vector, title: layer.vector ? undefined : 'Vectorize this layer first' },
            ]}
          />
        </section>
      )}
      <p className={cx('text-[11px] leading-snug text-ink-500')}>
        Tracing runs in a Web Worker in your browser. Presets only change how paths are fitted; they never send the image anywhere.
      </p>
    </div>
  );
}
