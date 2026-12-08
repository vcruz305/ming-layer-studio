import { Workspace } from './canvas/Workspace';
import { useStudio } from './state/store';
import { AboutDialog } from './components/AboutDialog';
import { ConnectionWizard } from './components/ConnectionWizard';
import { ExportDialog } from './components/ExportDialog';
import { StatusBar } from './components/StatusBar';
import { ToolPanel } from './components/ToolPanel';
import { TopBar } from './components/TopBar';
import { RightPanel } from './components/RightPanel';
import { Welcome } from './components/Welcome';
import { useShortcuts } from './components/useShortcuts';
import { useUi } from './components/ui-store';
import { DemoPicker } from './demo/DemoPicker';

export default function App() {
  useShortcuts();
  const doc = useStudio((s) => s.doc);
  const drawers = useUi((s) => s.drawers);
  const closeDrawers = useUi((s) => s.closeDrawers);
  const drawerOpen = drawers.tools || drawers.layers;

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-ink-900 text-ink-100">
      <a
        href="#studio-canvas"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[60] focus:rounded-md focus:bg-accent focus:px-3 focus:py-2 focus:text-ink-950"
      >
        Skip to canvas
      </a>
      <TopBar />
      <div className="relative flex min-h-0 flex-1">
        <ToolPanel />
        <main id="studio-canvas" aria-label="Canvas" className="relative min-w-0 flex-1 overflow-hidden bg-ink-900">
          {doc ? (
            // Workspace renders BoxTool itself in Decompose mode (A3), so App does not add a second overlay.
            <div id="canvas-viewport" className="absolute inset-0 overflow-hidden">
              <Workspace />
            </div>
          ) : (
            <Welcome />
          )}
        </main>
        <RightPanel />
        {drawerOpen && (
          <button
            type="button"
            aria-label="Close panels"
            onClick={closeDrawers}
            className="fixed inset-x-0 top-14 bottom-10 z-20 bg-black/50 min-[900px]:hidden"
          />
        )}
      </div>
      <StatusBar />
      <ConnectionWizard />
      <DemoPicker />
      <ExportDialog />
      <AboutDialog />
    </div>
  );
}
