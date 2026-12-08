import { useStudio } from '../state/store';
import type { Mode } from '../state/contract';
import { DecomposePanel } from './panels/DecomposePanel';
import { EditPanel } from './panels/EditPanel';
import { GeneratePanel } from './panels/GeneratePanel';
import { VectorizePanel } from './panels/VectorizePanel';
import { ModeTabs } from './ModeTabs';
import { cx } from './ui';
import { useUi } from './ui-store';

const TITLES: Record<Mode, { title: string; sub: string }> = {
  generate: { title: 'Generate', sub: 'Create an image with your local Design model.' },
  decompose: { title: 'Decompose', sub: 'Split an image into editable layers.' },
  edit: { title: 'Edit', sub: 'Arrange layers, add text, or run a whole-image edit.' },
  vectorize: { title: 'Vectorize', sub: 'Trace layers into clean SVG paths.' },
};

/** Left drawer: the current mode's tools and inference controls. Fixed overlay below 900px. */
export function ToolPanel() {
  const mode = useStudio((s) => s.mode);
  const open = useUi((s) => s.drawers.tools);
  const info = TITLES[mode];

  return (
    <aside
      id="tools-drawer"
      aria-label="Tools"
      className={cx(
        'w-[min(88vw,320px)] shrink-0 flex-col border-r border-ink-700 bg-ink-800',
        open ? 'fixed top-14 bottom-10 left-0 z-30 flex shadow-2xl shadow-black/50' : 'hidden',
        'min-[900px]:static min-[900px]:z-auto min-[900px]:flex min-[900px]:w-[300px] min-[900px]:shadow-none',
      )}
    >
      <div className="shrink-0 border-b border-ink-700 px-4 py-3">
        <h2 className="text-sm font-semibold text-ink-50">{info.title}</h2>
        <p className="mt-0.5 text-xs text-ink-400">{info.sub}</p>
      </div>
      <div className="border-b border-ink-700 px-3 py-2 md:hidden">
        <ModeTabs variant="block" idPrefix="drawer-mode-tab" />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {mode === 'generate' && <GeneratePanel />}
        {mode === 'decompose' && <DecomposePanel />}
        {mode === 'edit' && <EditPanel />}
        {mode === 'vectorize' && <VectorizePanel />}
      </div>
    </aside>
  );
}
