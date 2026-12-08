import { useState } from 'react';
import { useStudio } from '../../state/store';
import { useConnection } from '../../state/connection';
import { createProvider } from '../../providers';
import { exportFlattenedPng } from '../../export';
import { aiEditLayer, nextTextLayer } from '../actions';
import { runJob, cancelJob } from '../jobs';
import { DESIGN_MODEL } from '../links';
import { useNow } from '../hooks';
import { Icon } from '../icons';
import { useUi } from '../ui-store';
import { Button, Disclosure, Field, Kbd, Notice, Spinner, TEXTAREA_CLASS, SectionTitle } from '../ui';
import { DemoRunNotice, useIsDemo } from '../PrecomputedBadge';
import { elapsedSeconds, supports } from './shared';

const EDIT_LABEL = 'AI edit (whole image)';

const SHORTCUTS: { keys: string[]; text: string }[] = [
  { keys: ['V'], text: 'Edit (move) tool' },
  { keys: ['B'], text: 'Box tool (Decompose)' },
  { keys: ['E'], text: 'Explode view on/off' },
  { keys: ['0'], text: 'Fit to view' },
  { keys: ['Ctrl/⌘', 'Z'], text: 'Undo (Shift for redo)' },
  { keys: ['Ctrl/⌘', 'D'], text: 'Duplicate layer' },
  { keys: ['Del'], text: 'Delete layer' },
  { keys: ['Ctrl/⌘', 'S'], text: 'Save project' },
  { keys: ['Alt', '↑↓'], text: 'Move selected layer in stack' },
];

export function EditPanel() {
  const doc = useStudio((s) => s.doc);
  const selectedId = useStudio((s) => s.selectedId);
  const selected = useStudio((s) => (s.doc && s.selectedId ? s.doc.layers.find((l) => l.id === s.selectedId) : undefined));
  const addLayers = useStudio((s) => s.addLayers);
  const select = useStudio((s) => s.select);
  const prompt = useUi((s) => s.editPrompt);
  const setPrompt = useUi((s) => s.setEditPrompt);
  const caps = useConnection((s) => s.lastTest.design?.capabilities);
  const activeJob = useStudio((s) => s.jobs.find((j) => j.kind === 'generate' && j.label === EDIT_LABEL && !j.done && !j.error));
  const now = useNow(!!activeJob);
  const [error, setError] = useState<string | null>(null);
  const busy = !!activeJob;
  const isDemo = useIsDemo();
  const canEdit = !!doc && !isDemo && prompt.trim().length > 0 && !busy && supports(caps, 'edit');

  function addText() {
    const current = useStudio.getState().doc;
    if (!current) return;
    const layer = nextTextLayer(current);
    addLayers([layer]);
    select(layer.id);
  }

  async function runEdit() {
    const current = useStudio.getState().doc;
    if (!current || !canEdit) return;
    setError(null);
    const cfg = useConnection.getState().design;
    const text = prompt.trim();
    const outcome = await runJob('generate', EDIT_LABEL, async (signal) => {
      const image = await exportFlattenedPng(current);
      const img = await createProvider(cfg).editImage({ image, prompt: text }, signal);
      return aiEditLayer(current, img, {
        model: cfg.model || DESIGN_MODEL,
        runtime: cfg.protocol,
        prompt: text,
        workingSize: [img.width, img.height],
      });
    });
    if (outcome.ok) {
      addLayers([outcome.value]);
      select(outcome.value.id);
    } else if (!outcome.cancelled) {
      setError(outcome.error);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      {!doc && <Notice tone="info" title="No project open">Open an image or a demo to edit its layers.</Notice>}

      <section aria-labelledby="edit-add-title">
        <SectionTitle>
          <span id="edit-add-title">Add</span>
        </SectionTitle>
        <Button className="w-full" disabled={!doc} onClick={addText}>
          <Icon name="text" /> Add text layer
        </Button>
        <p className="mt-2 text-xs text-ink-400">
          {selected
            ? `Selected: ${selected.name}. Change it in the properties panel on the right.`
            : selectedId
              ? 'The selected layer is no longer in the stack.'
              : 'Select a layer on the canvas or in the layer stack to edit its position, size and colour.'}
        </p>
      </section>

      <section aria-labelledby="edit-ai-title" className="flex flex-col gap-2">
        <SectionTitle>
          <span id="edit-ai-title">AI edit (whole image)</span>
        </SectionTitle>
        {isDemo ? (
          <DemoRunNotice action="run an AI edit" />
        ) : (
          <>
            <Field label="Edit instruction" hint="Runs on the flattened image with the Design endpoint. The result is added as a new top layer, so the originals stay underneath.">
              <textarea className={TEXTAREA_CLASS} rows={3} value={prompt} disabled={!doc || busy} placeholder="Make the sky a sunset" onChange={(e) => setPrompt(e.target.value)} />
            </Field>
            {caps && !caps.edit && <Notice tone="warn">The connected endpoint does not advertise image editing.</Notice>}
            {busy && activeJob ? (
              <Button variant="ghost" size="sm" onClick={() => cancelJob(activeJob.id)}>
                <Spinner /> Editing… {elapsedSeconds(activeJob.startedAt, now)} s (cancel)
              </Button>
            ) : (
              <Button variant="secondary" disabled={!canEdit} onClick={runEdit}>
                <Icon name="sparkle" /> Run edit
              </Button>
            )}
            {error && (
              <Notice tone="error" title="Edit failed">
                {error}
              </Notice>
            )}
          </>
        )}
      </section>

      <Disclosure title="Keyboard shortcuts">
        <dl className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-2 text-xs">
          {SHORTCUTS.map((s) => (
            <div key={s.text} className="contents">
              <dt className="flex gap-1 whitespace-nowrap">
                {s.keys.map((k) => (
                  <Kbd key={k}>{k}</Kbd>
                ))}
              </dt>
              <dd className="text-ink-300">{s.text}</dd>
            </div>
          ))}
        </dl>
      </Disclosure>
    </div>
  );
}
