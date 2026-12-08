import { useState } from 'react';
import { useStudio } from '../../state/store';
import { useConnection } from '../../state/connection';
import { createProvider } from '../../providers';
import { docFromImage } from '../../state/importers';
import { ASPECTS, LONG_EDGE_OPTIONS, sizeForAspect, type AspectId } from '../aspect';
import { confirmReplace } from '../actions';
import { cancelJob, runJob } from '../jobs';
import { DESIGN_MODEL } from '../links';
import { useNow } from '../hooks';
import { Icon } from '../icons';
import { useUi } from '../ui-store';
import { Button, Checkbox, Field, IconButton, INPUT_CLASS, Notice, NumberInput, SectionTitle, SELECT_CLASS, Spinner, TEXTAREA_CLASS, cx } from '../ui';
import { elapsedSeconds, parseSeed, randomSeed, roleModelId, supports, supportsTransparent } from './shared';

export const GENERATE_LABEL = 'Generating image';

export function GeneratePanel() {
  const form = useUi((s) => s.generate);
  const patch = useUi((s) => s.patchGenerate);
  const doc = useStudio((s) => s.doc);
  const loadDoc = useStudio((s) => s.loadDoc);
  const setMode = useStudio((s) => s.setMode);
  const activeJob = useStudio((s) => s.jobs.find((j) => j.kind === 'generate' && j.label === GENERATE_LABEL && !j.done && !j.error));
  const now = useNow(!!activeJob);
  const design = useConnection((s) => s.lastTest.design);
  const caps = design?.capabilities;
  const [error, setError] = useState<string | null>(null);

  const size = sizeForAspect(form.aspect, form.longEdge);
  const busy = !!activeJob;
  const transparentOk = supportsTransparent(caps);
  const canRun = form.prompt.trim().length > 0 && !busy && supports(caps, 'generate');

  async function onGenerate() {
    if (!canRun || !confirmReplace()) return;
    setError(null);
    const conn = useConnection.getState();
    // One server for both roles: the Generate request must name the Design model, never the Layer id.
    const cfg = conn.shared
      ? { ...conn.design, model: roleModelId('design', [conn.design.model, ...(conn.lastTest.design?.models ?? [])]) }
      : conn.design;
    const prompt = form.prompt.trim();
    const seed = parseSeed(form.seed);
    const transparent = form.transparent && transparentOk;
    const result = await runJob('generate', GENERATE_LABEL, async (signal) => {
      const provider = createProvider(cfg);
      const img = await provider.generateImage({ prompt, width: size.width, height: size.height, seed, steps: form.steps, cfg: form.cfg, transparent }, signal);
      const next = await docFromImage(img.image, 'generated.png');
      next.meta.generation = {
        model: cfg.model || DESIGN_MODEL,
        prompt,
        width: img.width,
        height: img.height,
        seed,
        steps: form.steps,
        cfg: form.cfg,
        ms: img.ms,
      };
      return next;
    });
    if (result.ok) {
      loadDoc(result.value);
      useStudio.getState().select(null);
    } else if (!result.cancelled) {
      setError(result.error);
    }
  }

  const generation = doc && !doc.meta.demo ? doc.meta.generation : undefined;

  return (
    <div className="flex flex-col gap-5">
      {!design && (
        <Notice
          tone="info"
          title="Connection not tested"
          action={
            <Button size="sm" onClick={() => useUi.getState().openDialog('connection')}>
              <Icon name="plug" /> Connect Your Local AI
            </Button>
          }
        >
          Generation uses the Design endpoint. Test the connection to see what it supports.
        </Notice>
      )}
      {caps && !caps.generate && <Notice tone="warn">The connected endpoint does not advertise image generation.</Notice>}

      <Field label="Prompt" hint="Describe the picture. You can split it into layers afterwards.">
        <textarea
          className={TEXTAREA_CLASS}
          rows={4}
          maxLength={2000}
          value={form.prompt}
          disabled={busy}
          placeholder="A lighthouse on a basalt cliff at dusk, soft watercolour"
          onChange={(e) => patch({ prompt: e.target.value })}
        />
      </Field>

      <div>
        <SectionTitle>Aspect</SectionTitle>
        <div role="radiogroup" aria-label="Aspect ratio" className="grid grid-cols-5 gap-1.5">
          {ASPECTS.map((a) => {
            const on = a.id === form.aspect;
            const box = 26;
            const tw = a.w >= a.h ? box : Math.round((box * a.w) / a.h);
            const th = a.w >= a.h ? Math.round((box * a.h) / a.w) : box;
            return (
              <button
                key={a.id}
                type="button"
                role="radio"
                aria-checked={on}
                aria-label={`${a.label} (${a.id})`}
                title={a.label}
                disabled={busy}
                onClick={() => patch({ aspect: a.id as AspectId })}
                className={cx(
                  'flex flex-col items-center gap-1.5 rounded-md border px-1 py-2 text-[11px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50',
                  on ? 'border-accent bg-accent/10 text-ink-50' : 'border-ink-600 text-ink-400 hover:border-ink-500 hover:text-ink-200',
                )}
              >
                <span className="flex h-[26px] items-center justify-center">
                  <span className={cx('rounded-[3px] border-2', on ? 'border-accent' : 'border-ink-400')} style={{ width: tw, height: th }} />
                </span>
                {a.id}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Long edge">
          <select className={SELECT_CLASS} value={form.longEdge} disabled={busy} onChange={(e) => patch({ longEdge: Number(e.target.value) })}>
            {LONG_EDGE_OPTIONS.map((n) => (
              <option key={n} value={n}>
                {n} px
              </option>
            ))}
          </select>
        </Field>
        <div className="flex min-w-0 flex-col gap-1.5">
          <span className="text-xs font-medium text-ink-300">Output size</span>
          <div className="flex h-9 items-center rounded-md border border-ink-700 bg-ink-900 px-2.5 text-sm text-ink-200 tabular-nums" aria-live="polite">
            {size.width} × {size.height}
          </div>
        </div>
      </div>

      <Field label="Seed" hint="Leave empty for a random seed.">
        <div className="flex gap-1.5">
          <input
            className={INPUT_CLASS}
            inputMode="numeric"
            placeholder="random"
            value={form.seed}
            disabled={busy}
            onChange={(e) => patch({ seed: e.target.value.replace(/[^0-9]/g, '') })}
          />
          <IconButton label="Pick a random seed" icon="shuffle" disabled={busy} onClick={() => patch({ seed: randomSeed() })} />
        </div>
      </Field>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Steps">
          <NumberInput value={form.steps} min={1} max={100} step={1} disabled={busy} onCommit={(v) => patch({ steps: v })} />
        </Field>
        <Field label="CFG">
          <NumberInput value={form.cfg} min={0} max={20} step={0.1} decimals={1} disabled={busy} onCommit={(v) => patch({ cfg: v })} />
        </Field>
      </div>

      <Checkbox
        label="Transparent background"
        checked={form.transparent && transparentOk}
        disabled={!transparentOk || busy}
        title={transparentOk ? undefined : 'Not available: the connected endpoint does not advertise transparent output. Test the connection to check.'}
        onChange={(e) => patch({ transparent: e.target.checked })}
      />

      <div className="flex flex-col gap-2">
        <Button variant="primary" size="lg" className="w-full" disabled={!canRun} onClick={onGenerate}>
          {busy ? (
            <>
              <Spinner /> Generating… {activeJob && elapsedSeconds(activeJob.startedAt, now)} s
            </>
          ) : (
            <>
              <Icon name="sparkle" /> Generate
            </>
          )}
        </Button>
        {busy && activeJob && (
          <Button variant="ghost" size="sm" onClick={() => cancelJob(activeJob.id)}>
            <Icon name="stop" /> Cancel generation
          </Button>
        )}
        {!busy && form.prompt.trim() === '' && <p className="text-center text-xs text-ink-500">Write a prompt to enable Generate.</p>}
      </div>

      {error && (
        <Notice tone="error" title="Generation failed">
          {error}
        </Notice>
      )}

      {generation && !busy && (
        <Notice
          tone="ok"
          title="Image generated"
          action={
            <Button size="sm" variant="primary" onClick={() => setMode('decompose')}>
              <Icon name="layers" /> Decompose this image
            </Button>
          }
        >
          {generation.width}×{generation.height}
          {generation.ms ? ` · ${(generation.ms / 1000).toFixed(1)} s` : ''} · {generation.model}
        </Notice>
      )}
    </div>
  );
}
