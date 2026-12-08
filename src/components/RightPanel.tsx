import { useStudio } from '../state/store';
import { cx } from './ui';
import { useUi } from './ui-store';
import { LayerStack } from './LayerStack';
import { PropertiesPanel } from './PropertiesPanel';

/** Right drawer: layer stack over properties. Fixed overlay below 900px. */
export function RightPanel() {
  const open = useUi((s) => s.drawers.layers);
  const hasDoc = useStudio((s) => s.doc !== null);
  return (
    <aside
      id="layers-drawer"
      aria-label="Layers and properties"
      className={cx(
        'w-[min(88vw,320px)] shrink-0 flex-col border-l border-ink-700 bg-ink-800',
        open ? 'fixed top-14 right-0 bottom-10 z-30 flex shadow-2xl shadow-black/50' : 'hidden',
        'min-[900px]:static min-[900px]:z-auto min-[900px]:flex min-[900px]:w-[300px] min-[900px]:shadow-none',
        hasDoc ? '' : 'opacity-90',
      )}
    >
      <div className="flex min-h-0 flex-[1_1_50%] flex-col border-b border-ink-700">
        <LayerStack />
      </div>
      <div className="min-h-0 flex-[1_1_50%] overflow-y-auto">
        <div className="border-b border-ink-700 px-4 py-2.5">
          <h2 className="text-sm font-semibold text-ink-100">Properties</h2>
        </div>
        <PropertiesPanel />
      </div>
    </aside>
  );
}
