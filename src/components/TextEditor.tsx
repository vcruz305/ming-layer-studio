import { useStudio } from '../state/store';
import type { Layer, TextData } from '../types';
import { FONT_WEIGHTS, SYSTEM_FONT_FAMILIES } from './fonts';
import { useGesture } from './hooks';
import { Field, NumberInput, SELECT_CLASS, SectionTitle, Segmented, TEXTAREA_CLASS } from './ui';

const HEX = /^#[0-9a-fA-F]{6}$/;

/** Text layer properties. Typing is one undo step per focus session; numeric fields commit on blur/Enter. */
export function TextEditor({ layer }: { layer: Layer }) {
  const updateLayer = useStudio((s) => s.updateLayer);
  const gesture = useGesture();
  const t = layer.text;
  if (!t) return null;

  const set = (patch: Partial<TextData>) => updateLayer(layer.id, { text: { ...t, ...patch } });
  const fontOptions = SYSTEM_FONT_FAMILIES.some((f) => f.value === t.fontFamily)
    ? SYSTEM_FONT_FAMILIES
    : [{ label: 'Current (custom stack)', value: t.fontFamily }, ...SYSTEM_FONT_FAMILIES];
  const weightOptions = FONT_WEIGHTS.includes(t.fontWeight) ? FONT_WEIGHTS : [...FONT_WEIGHTS, t.fontWeight].sort((a, b) => a - b);

  return (
    <section aria-labelledby="text-editor-title" className="flex flex-col gap-3">
      <SectionTitle>
        <span id="text-editor-title">Text</span>
      </SectionTitle>

      <Field label="Content">
        <textarea
          rows={3}
          className={TEXTAREA_CLASS}
          value={t.text}
          onFocus={gesture.begin}
          onBlur={gesture.end}
          onChange={(e) => set({ text: e.target.value })}
        />
      </Field>

      <Field label="Font family">
        <select className={SELECT_CLASS} value={t.fontFamily} onChange={(e) => set({ fontFamily: e.target.value })}>
          {fontOptions.map((f) => (
            <option key={f.label} value={f.value}>
              {f.label}
            </option>
          ))}
        </select>
      </Field>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Size (px)">
          <NumberInput value={t.fontSize} min={4} max={1000} step={1} onCommit={(v) => set({ fontSize: v })} />
        </Field>
        <Field label="Weight">
          <select className={SELECT_CLASS} value={t.fontWeight} onChange={(e) => set({ fontWeight: Number(e.target.value) })}>
            {weightOptions.map((w) => (
              <option key={w} value={w}>
                {w}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Letter spacing">
          <NumberInput value={t.letterSpacing} min={-50} max={300} step={0.5} decimals={1} onCommit={(v) => set({ letterSpacing: v })} />
        </Field>
        <Field label="Colour">
          <input
            type="color"
            aria-label="Text colour"
            className="h-9 w-full rounded-md border border-ink-600 bg-ink-900"
            value={HEX.test(t.color) ? t.color : '#ffffff'}
            onFocus={gesture.begin}
            onBlur={gesture.end}
            onChange={(e) => set({ color: e.target.value })}
          />
        </Field>
      </div>

      <AlignGroup value={t.align} onChange={(align) => set({ align })} />
    </section>
  );
}

function AlignGroup({ value, onChange }: { value: TextData['align']; onChange: (v: TextData['align']) => void }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs font-medium text-ink-300">Alignment</span>
      <Segmented<TextData['align']>
        label="Text alignment"
        value={value}
        className="w-full"
        onChange={onChange}
        options={[
          { value: 'left', label: 'Left' },
          { value: 'center', label: 'Centre' },
          { value: 'right', label: 'Right' },
        ]}
      />
    </div>
  );
}
