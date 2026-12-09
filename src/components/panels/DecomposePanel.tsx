import { useState } from 'react';
import { useStudio } from '../../state/store';
import { useConnection } from '../../state/connection';
import { buildBBoxPrompt, createProvider, toNormalizedBox } from '../../providers';
import { layersFromDecompose } from '../../state/importers';
import type { BBoxTarget, DecomposeMode, DecompositionMeta } from '../../types';
import { confirmReplace, getSourceBlob } from '../actions';
import { runJob, cancelJob } from '../jobs';
import { LAYER_MODEL } from '../links';
import { useNow } from '../hooks';
import { Icon, type IconName } from '../icons';
import { moveBox, normalizeOrders, removeBox, renameBox } from '../boxes';
import { DemoRunNotice, useIsDemo } from '../PrecomputedBadge';
import { useUi } from '../ui-store';
import { Button, Disclosure, Field, IconButton, INPUT_CLASS, Kbd, Notice, NumberInput, RangeInput, Segmented, SectionTitle, Spinner, TEXTAREA_CLASS, cx } from '../ui';
import { elapsedSeconds, parseSeed, roleModelId, supports } from './shared';

const DECOMPOSE_LABEL = 'Decomposing image';
const EXTRACT_LABEL = 'Extracting objects';

const SUBS: { value: DecomposeMode; label: string; desc: string; icon: IconName; cap: 'decompose' | 'rig' | 'bbox' }[] = [
  { value: 'auto', label: 'Auto', desc: 'The model chooses a layer split (2–10 layers).', icon: 'layers', cap: 'decompose' },
  { value: 'semantic', label: 'Semantic', desc: 'Describe what the layers should contain.', icon: 'text', cap: 'decompose' },
  { value: 'rig', label: 'Rig', desc: 'Split a character into its parts.', icon: 'sliders', cap: 'rig' },
  { value: 'bbox', label: 'Boxes', desc: 'Extract only the objects you box on the canvas.', icon: 'box', cap: 'bbox' },
];

export function DecomposePanel() {
  const doc = useStudio((s) => s.doc);
  const boxes = useStudio((s) => s.boxes);
  const setBoxes = useStudio((s) => s.setBoxes);
  const sub = useUi((s) => s.decomposeSub);
  const setSub = useUi((s) => s.setDecomposeSub);
  const form = useUi((s) => s.decompose);
  const patch = useUi((s) => s.patchDecompose);
  const lastDecompose = useUi((s) => s.lastDecompose);
  const setLastDecompose = useUi((s) => s.setLastDecompose);
  const shared = useConnection((s) => s.shared);
  const activeTest = useConnection((s) => (s.shared ? s.lastTest.design : s.lastTest.layer));
  const caps = activeTest?.capabilities;
  const layerTested = !!activeTest;
  const activeJob = useStudio((s) => s.jobs.find((j) => j.kind === 'decompose' && !j.done && !j.error));
  const now = useNow(!!activeJob);
  const [error, setError] = useState<string | null>(null);

  const busy = !!activeJob;
  const isDemo = useIsDemo();
  const ordered = normalizeOrders(boxes);
  const targets: BBoxTarget[] = doc
    ? ordered.map((b) => ({ id: b.id, name: b.name, box: toNormalizedBox(b.rect, doc.width, doc.height), order: b.order }))
    : [];
  const bboxPrompt = targets.length > 0 ? buildBBoxPrompt(targets) : '';
  const maxLayers = Math.min(10, caps?.maxLayers ?? 10);
  const buckets = caps?.buckets && caps.buckets.length > 0 ? caps.buckets : [512, 1024];
  const numLayers = Math.min(form.numLayers, maxLayers);
  const layerCount = doc?.layers.length ?? 0;

  const subSupported = (cap: 'decompose' | 'rig' | 'bbox') => supports(caps, cap);
  const canRun = !!doc && !busy && !isDemo && subSupported(sub === 'auto' || sub === 'semantic' ? 'decompose' : sub) && (sub !== 'bbox' || targets.length > 0);

  async function onRun() {
    const current = useStudio.getState().doc;
    if (!current || !canRun || current.meta.demo || !confirmReplace()) return;
    setError(null);
    // Connection store does not mirror design into layer when shared, so resolve it here.
    // A shared endpoint keeps the design entry's URL/key/protocol, but the request must name
    // the Layer model (sending the Design model id makes the server reject the job).
    const conn = useConnection.getState();
    const layerCfg = conn.shared
      ? {
          ...conn.design,
          model: roleModelId('layer', [...(conn.lastTest.design?.models ?? []), conn.layer.model]),
          timeoutMs: Math.max(conn.design.timeoutMs, conn.layer.timeoutMs, 1_800_000),
        }
      : conn.layer;
    const seed = parseSeed(form.seed);
    const mode = sub;
    const bucket = form.bucket;
    const prompt = mode === 'semantic' || mode === 'rig' ? form.prompt.trim() || undefined : undefined;
    const snapshotTargets = targets;

    const outcome = await runJob(
      'decompose',
      mode === 'bbox' ? EXTRACT_LABEL : DECOMPOSE_LABEL,
      async (signal) => {
        const provider = createProvider(layerCfg);
        const image = await getSourceBlob(current);
        const common = { image, bucket, steps: form.steps, cfg: form.cfg, seed };
        const result =
          mode === 'bbox'
            ? await provider.extractObjects({ ...common, mode: 'bbox', boxes: snapshotTargets }, signal)
            : await provider.decomposeImage(
                { ...common, mode, numLayers: mode === 'auto' ? numLayers : undefined, prompt },
                signal,
              );
        const meta: DecompositionMeta = {
          model: layerCfg.model || LAYER_MODEL,
          runtime: typeof result.meta.runtime === 'string' ? result.meta.runtime : layerCfg.protocol,
          mode,
          prompt: result.requestPrompt,
          workingSize: result.workingSize,
          ms: result.ms,
          seed,
          steps: form.steps,
          cfg: form.cfg,
          bucket,
        };
        const built = await layersFromDecompose(result, current, meta);
        return { result, meta, built };
      },
    );

    if (!outcome.ok) {
      if (!outcome.cancelled) setError(outcome.error);
      return;
    }
    const { result, meta, built } = outcome.value;
    const latest = useStudio.getState().doc ?? current;
    // Re-decomposing replaces the layer stack, so the store's undo history is reset with it.
    useStudio.getState().loadDoc({
      ...latest,
      layers: built.layers,
      composite: built.composite ?? latest.composite,
      meta: { ...latest.meta, decomposition: meta },
    });
    useStudio.getState().select(null);
    setLastDecompose({ mode, ms: result.ms, workingSize: result.workingSize, requestPrompt: result.requestPrompt });
  }

  const activeLabel = sub === 'bbox' ? `Extract ${targets.length} object${targets.length === 1 ? '' : 's'}` : 'Decompose into layers';

  return (
    <div className="flex flex-col gap-5">
      {!doc && <Notice tone="info" title="Open an image first">Generate one, or open a PNG, JPG or WebP from the welcome screen.</Notice>}
      {isDemo && <DemoRunNotice action="decompose" />}
      {caps === undefined && doc && !layerTested && !isDemo && (
        <Notice tone="info" action={<Button size="sm" onClick={() => useUi.getState().openDialog('connection')}><Icon name="plug" /> Test the layer endpoint</Button>}>
          {shared ? 'Design endpoint' : 'Layer endpoint'} not tested yet; the model's capabilities are unknown.
        </Notice>
      )}

      <div className="flex flex-col gap-2">
        <Segmented<DecomposeMode>
          label="Decomposition method"
          value={sub}
          onChange={setSub}
          className="grid w-full grid-cols-4"
          options={SUBS.map((s) => ({
            value: s.value,
            label: s.label,
            title: subSupported(s.cap) ? s.desc : `${s.label}: not supported by the connected layer endpoint`,
            disabled: !subSupported(s.cap) || busy,
          }))}
        />
        <p className="text-xs text-ink-400">{SUBS.find((s) => s.value === sub)?.desc}</p>
      </div>

      {sub === 'auto' && (
        <Field label={`Layers: ${numLayers}`} hint={`Between 2 and ${maxLayers} layers.`}>
          <div className="flex items-center gap-3">
            <RangeInput aria-label="Number of layers" min={2} max={maxLayers} step={1} value={numLayers} disabled={busy} onChange={(e) => patch({ numLayers: Number(e.target.value) })} />
            <NumberInput aria-label="Layer count" className="w-16" value={numLayers} min={2} max={maxLayers} step={1} disabled={busy} onCommit={(v) => patch({ numLayers: v })} />
          </div>
        </Field>
      )}

      {(sub === 'semantic' || sub === 'rig') && (
        <Field label={sub === 'semantic' ? 'Layer description' : 'Character prompt (optional)'} hint={sub === 'rig' ? 'Leave empty to use the documented rig prompt.' : 'Name the layers you want, for example "sky, mountains, lake, trees".'}>
          <textarea className={TEXTAREA_CLASS} rows={3} value={form.prompt} disabled={busy} onChange={(e) => patch({ prompt: e.target.value })} />
        </Field>
      )}

      {sub === 'bbox' && (
        <div className="flex flex-col gap-2">
          <SectionTitle action={<span className="text-[11px] text-ink-500">Top = front-most</span>}>Boxes</SectionTitle>
          {ordered.length === 0 ? (
            <Notice tone="info">
              Press <Kbd>B</Kbd> and drag on the canvas to box each object you want extracted.
            </Notice>
          ) : (
            <ol className="flex flex-col gap-1.5" aria-label="Bounding boxes, front-most first">
              {ordered.map((b, i) => (
                <li key={b.id} className="flex items-center gap-1 rounded-md border border-ink-700 bg-ink-900 py-1 pr-1 pl-2">
                  <span className="w-4 text-center text-[11px] text-ink-500 tabular-nums">{i + 1}</span>
                  <input
                    aria-label={`Name of box ${i + 1}`}
                    className={cx(INPUT_CLASS, 'h-7 px-2 text-xs')}
                    value={b.name}
                    disabled={busy}
                    onChange={(e) => setBoxes(renameBox(ordered, b.id, e.target.value))}
                  />
                  <IconButton label={`Move ${b.name} toward the front`} icon="arrowUp" disabled={busy || i === 0} onClick={() => setBoxes(moveBox(ordered, b.id, -1))} />
                  <IconButton label={`Move ${b.name} toward the back`} icon="arrowDown" disabled={busy || i === ordered.length - 1} onClick={() => setBoxes(moveBox(ordered, b.id, 1))} />
                  <IconButton label={`Delete ${b.name}`} icon="trash" disabled={busy} onClick={() => setBoxes(removeBox(ordered, b.id))} />
                </li>
              ))}
            </ol>
          )}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        <Field label="Working bucket" hint="Model working size per side.">
          <Segmented<string>
            label="Working bucket"
            value={String(form.bucket)}
            disabled={busy}
            className="w-full"
            onChange={(v) => patch({ bucket: Number(v) as 512 | 1024 })}
            options={buckets.map((b) => ({ value: String(b), label: `${b}` }))}
          />
        </Field>
        <Field label="Seed" hint="Empty = random">
          <input className={INPUT_CLASS} inputMode="numeric" placeholder="random" value={form.seed} disabled={busy} onChange={(e) => patch({ seed: e.target.value.replace(/[^0-9]/g, '') })} />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Steps">
          <NumberInput value={form.steps} min={1} max={100} step={1} disabled={busy} onCommit={(v) => patch({ steps: v })} />
        </Field>
        <Field label="CFG">
          <NumberInput value={form.cfg} min={0} max={20} step={0.1} decimals={1} disabled={busy} onCommit={(v) => patch({ cfg: v })} />
        </Field>
      </div>

      <div className="flex flex-col gap-2">
        <Button variant="primary" size="lg" className="w-full" disabled={!canRun} onClick={onRun}>
          {busy ? (
            <>
              <Spinner /> Working… {activeJob && elapsedSeconds(activeJob.startedAt, now)} s
            </>
          ) : (
            <>
              <Icon name="layers" /> {activeLabel}
            </>
          )}
        </Button>
        {busy && activeJob && (
          <Button variant="ghost" size="sm" onClick={() => cancelJob(activeJob.id)}>
            <Icon name="stop" /> Cancel
          </Button>
        )}
        {layerCount > 0 && !busy && !isDemo && (
          <p className="text-xs text-amber-200/90">Decomposing replaces the current {layerCount} layer{layerCount === 1 ? '' : 's'}. Save the project first to keep them.</p>
        )}
      </div>

      {error && (
        <Notice tone="error" title="Decomposition failed">
          {error}
        </Notice>
      )}

      {lastDecompose && !busy && !error && !isDemo && (
        <Notice tone="ok" title={`${layerCount} layers`}>
          {(lastDecompose.ms / 1000).toFixed(1)} s · working {lastDecompose.workingSize[0]}×{lastDecompose.workingSize[1]} · {lastDecompose.mode}
        </Notice>
      )}

      <Disclosure title="Advanced: prompt sent to the model">
        {sub === 'bbox' ? (
          <pre className="max-h-48 overflow-auto rounded bg-ink-950 p-2 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-ink-300">
            {bboxPrompt ||
              (lastDecompose?.mode === 'bbox' && lastDecompose.requestPrompt) ||
              'Box at least one object to see the prompt.'}
          </pre>
        ) : (
          <pre className="max-h-48 overflow-auto rounded bg-ink-950 p-2 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-ink-300">
            {lastDecompose?.requestPrompt ||
              (isDemo && doc?.meta.decomposition?.prompt
                ? `Precomputed prompt (from the demo bundle):\n${doc.meta.decomposition.prompt}`
                : 'The provider builds the documented default prompt. It appears here after the first run.')}
          </pre>
        )}
      </Disclosure>
    </div>
  );
}
