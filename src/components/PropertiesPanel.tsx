import { useStudio } from '../state/store';
import type { Layer, Transform } from '../types';
import { useGesture } from './hooks';
import { Icon } from './icons';
import { Badge, Button, Disclosure, Field, Notice, NumberInput, RangeInput, Segmented, SectionTitle, cx } from './ui';
import { TextEditor } from './TextEditor';

export function PropertiesPanel() {
  const doc = useStudio((s) => s.doc);
  const selectedId = useStudio((s) => s.selectedId);
  const layer = doc && selectedId ? doc.layers.find((l) => l.id === selectedId) : undefined;
  const updateLayer = useStudio((s) => s.updateLayer);
  const resetTransform = useStudio((s) => s.resetTransform);

  if (!doc) {
    return <Empty text="Open a project to see its properties." />;
  }
  if (!layer) {
    return (
      <Empty
        text={doc.layers.length ? 'Select a layer to edit its properties.' : 'Layer properties appear here once the project has layers.'}
        detail={`${doc.width} × ${doc.height} px`}
      />
    );
  }

  const locked = layer.locked;
  const t = layer.transform;
  const setT = (patch: Partial<Transform>) => updateLayer(layer.id, { transform: { ...t, ...patch } });

  return (
    <div className="flex flex-col gap-4 p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="truncate text-sm font-semibold text-ink-50" title={layer.name}>
            {layer.name}
          </h2>
          <div className="mt-1 flex flex-wrap gap-1">
            <Badge>{layer.kind}</Badge>
            <Badge>{layer.text ? 'text' : layer.mode}</Badge>
            {layer.provenance?.precomputed && <Badge className="text-accent">precomputed</Badge>}
            {locked && <Badge className="text-amber-200">locked</Badge>}
          </div>
        </div>
      </div>
      {locked && <p className="text-xs text-ink-400">Unlock the layer to change its position, size or colour.</p>}

      <fieldset disabled={locked} className="flex flex-col gap-4 disabled:opacity-60">
        <section aria-labelledby="prop-transform" className="grid grid-cols-2 gap-3">
          <div className="col-span-2 flex items-center justify-between">
            <SectionTitle>
              <span id="prop-transform">Transform</span>
            </SectionTitle>
          </div>
          <Field label="X (px)">
            <NumberInput value={Math.round(t.x)} step={1} onCommit={(v) => setT({ x: v })} />
          </Field>
          <Field label="Y (px)">
            <NumberInput value={Math.round(t.y)} step={1} onCommit={(v) => setT({ y: v })} />
          </Field>
          <Field label="Scale X">
            <NumberInput value={t.scaleX} min={0.01} max={20} step={0.01} decimals={2} onCommit={(v) => setT({ scaleX: v })} />
          </Field>
          <Field label="Scale Y">
            <NumberInput value={t.scaleY} min={0.01} max={20} step={0.01} decimals={2} onCommit={(v) => setT({ scaleY: v })} />
          </Field>
          <Field label="Rotation (°)" className="col-span-2">
            <NumberInput value={t.rotation} min={-360} max={360} step={0.5} decimals={1} onCommit={(v) => setT({ rotation: v })} />
          </Field>
          <div className="col-span-2 flex justify-end">
            <Button size="sm" variant="ghost" onClick={() => resetTransform(layer.id)}>
              <Icon name="refresh" /> Reset transform
            </Button>
          </div>
        </section>

        <OpacityField layerId={layer.id} opacity={layer.opacity} />

        <TintField layer={layer} />

        {layer.text && <TextEditor key={layer.id} layer={layer} />}

        {!layer.text && layer.raster && <RenderModeField layer={layer} />}

        <Provenance layer={layer} />
      </fieldset>
    </div>
  );
}

function OpacityField({ layerId, opacity }: { layerId: string; opacity: number }) {
  const updateLayer = useStudio((s) => s.updateLayer);
  const gesture = useGesture();
  const pct = Math.round(opacity * 100);
  return (
    <div className="flex flex-col gap-2">
      <Field label={`Opacity: ${pct}%`}>
        <div className="flex items-center gap-3">
          <RangeInput
            aria-label="Layer opacity"
            aria-valuetext={`${pct}%`}
            min={0}
            max={1}
            step={0.01}
            value={opacity}
            onPointerDown={gesture.begin}
            onPointerUp={gesture.end}
            onPointerCancel={gesture.end}
            onBlur={gesture.end}
            onChange={(e) => updateLayer(layerId, { opacity: Number(e.target.value) })}
          />
          <NumberInput aria-label="Layer opacity percent" className="w-16" value={pct} min={0} max={100} step={1} onCommit={(v) => updateLayer(layerId, { opacity: v / 100 })} />
        </div>
      </Field>
    </div>
  );
}

function TintField({ layer }: { layer: Layer }) {
  const updateLayer = useStudio((s) => s.updateLayer);
  const gesture = useGesture();
  const tint = layer.tint ?? null;
  return (
    <div className="flex flex-col gap-2">
      <span className="text-xs font-medium text-ink-300">Tint</span>
      <div className="flex items-center gap-2">
        <input
          type="color"
          aria-label="Tint colour"
          value={tint ?? '#808080'}
          onFocus={gesture.begin}
          onBlur={gesture.end}
          onChange={(e) => updateLayer(layer.id, { tint: e.target.value })}
          className="h-9 w-12 cursor-pointer rounded-md border border-ink-600 bg-ink-900"
        />
        <span className={cx('flex-1 font-mono text-xs tabular-nums', tint ? 'text-ink-200' : 'text-ink-500')}>{tint ?? 'No tint'}</span>
        <Button size="sm" variant="ghost" disabled={!tint} onClick={() => updateLayer(layer.id, { tint: null })}>
          Clear
        </Button>
      </div>
    </div>
  );
}

function RenderModeField({ layer }: { layer: Layer }) {
  const updateLayer = useStudio((s) => s.updateLayer);
  const current = layer.mode === 'vector' ? 'vector' : 'raster';
  return (
    <div className="flex flex-col gap-2">
      <Segmented<'raster' | 'vector'>
        label="Render mode"
        value={current}
        className="w-full"
        onChange={(m) => updateLayer(layer.id, { mode: m })}
        options={[
          { value: 'raster', label: 'Raster' },
          { value: 'vector', label: 'Vector', disabled: !layer.vector, title: layer.vector ? undefined : 'Vectorize this layer first' },
        ]}
      />
      {!layer.vector && (
        <p className="text-xs text-ink-400">
          Vector rendering needs a traced layer.{' '}
          <button type="button" className="text-accent underline-offset-2 hover:underline" onClick={() => useStudio.getState().setMode('vectorize')}>
            Open Vectorize
          </button>
        </p>
      )}
    </div>
  );
}

function Provenance({ layer }: { layer: Layer }) {
  const p = layer.provenance;
  if (!p) return null;
  const rows: [string, string | undefined][] = [
    ['Model', p.model],
    ['Runtime', p.runtime],
    ['Seed', p.seed !== undefined ? String(p.seed) : undefined],
    ['Steps', p.steps !== undefined ? String(p.steps) : undefined],
    ['CFG', p.cfg !== undefined ? String(p.cfg) : undefined],
    ['Working size', p.workingSize ? `${p.workingSize[0]} × ${p.workingSize[1]}` : undefined],
    ['Model index', p.modelIndex !== undefined ? String(p.modelIndex) : undefined],
  ];
  const visible = rows.filter((r): r is [string, string] => r[1] !== undefined);
  return (
    <Disclosure title="Provenance">
      {visible.length === 0 && !p.prompt ? (
        <Notice tone="info">No generation metadata for this layer.</Notice>
      ) : (
        <div className="flex flex-col gap-3">
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
            {visible.map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-ink-500">{k}</dt>
                <dd className="min-w-0 [overflow-wrap:anywhere] text-ink-200">{v}</dd>
              </div>
            ))}
          </dl>
          {p.prompt && (
            <div>
              <div className="mb-1 text-xs text-ink-500">Prompt</div>
              <pre className="max-h-40 overflow-auto rounded bg-ink-950 p-2 font-mono text-[11px] whitespace-pre-wrap text-ink-300">{p.prompt}</pre>
            </div>
          )}
        </div>
      )}
    </Disclosure>
  );
}

function Empty({ text, detail }: { text: string; detail?: string }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-1 p-6 text-center text-sm text-ink-500">
      <Icon name="sliders" className="mb-1 h-6 w-6 text-ink-600" />
      <p>{text}</p>
      {detail && <p className="text-xs tabular-nums">{detail}</p>}
    </div>
  );
}
