import { useStudio } from '../state/store';
import { useConnection } from '../state/connection';
import { LogoMark, Icon } from './icons';
import { Button, IconButton, StatusDot } from './ui';
import { ModeTabs } from './ModeTabs';
import { useUi } from './ui-store';
import { ProjectMenu } from './ProjectMenu';
import { PROJECT_NAME } from './links';
import { PrecomputedBadge, useIsDemo } from './PrecomputedBadge';

export function TopBar() {
  const docName = useStudio((s) => s.doc?.name);
  const isDemo = useIsDemo();
  const canUndo = useStudio((s) => s.canUndo());
  const canRedo = useStudio((s) => s.canRedo());
  const undo = useStudio((s) => s.undo);
  const redo = useStudio((s) => s.redo);
  const design = useConnection((s) => s.lastTest.design);
  const openDialog = useUi((s) => s.openDialog);
  const toggleDrawer = useUi((s) => s.toggleDrawer);
  const drawers = useUi((s) => s.drawers);

  const tone = design ? (design.ok ? 'ok' : 'bad') : 'idle';
  const statusText = design ? (design.ok ? 'connected' : 'last test failed') : 'not tested';

  return (
    <header className="flex h-14 shrink-0 items-center gap-2 border-b border-ink-700 bg-ink-850 px-3 sm:gap-3 sm:px-4">
      <IconButton
        label={drawers.tools ? 'Close tools panel' : 'Open tools panel'}
        icon="menu"
        active={drawers.tools}
        aria-expanded={drawers.tools}
        aria-pressed={undefined}
        aria-controls="tools-drawer"
        onClick={() => toggleDrawer('tools')}
        className="min-[900px]:hidden"
      />
      <div className="flex shrink-0 items-center gap-2">
        <LogoMark className="h-7 w-7" />
        <span className="hidden text-sm font-semibold tracking-tight text-ink-50 md:inline">{PROJECT_NAME}</span>
      </div>
      <span className="hidden h-5 w-px bg-ink-700 lg:block" aria-hidden="true" />
      <span className="hidden max-w-[12rem] truncate text-sm text-ink-300 2xl:block" title={docName ?? 'No project open'}>
        {docName ?? 'No project open'}
      </span>
      {isDemo && (
        <span className="hidden md:inline-flex">
          <PrecomputedBadge />
        </span>
      )}

      <nav aria-label="Mode" className="hidden min-w-0 flex-1 overflow-x-auto md:block">
        <ModeTabs />
      </nav>

      <div className="flex shrink-0 items-center gap-1">
        <IconButton label="Undo (Ctrl/Cmd+Z)" icon="undo" disabled={!canUndo} onClick={undo} />
        <IconButton label="Redo (Ctrl/Cmd+Shift+Z)" icon="redo" disabled={!canRedo} onClick={redo} />
      </div>
      <ProjectMenu />
      <IconButton label="About Ming Layer Studio" icon="info" onClick={() => openDialog('about')} className="hidden sm:inline-flex" />
      <Button
        size="sm"
        variant="secondary"
        onClick={() => openDialog('connection')}
        aria-label={`Connect Your Local AI (${statusText})`}
        title="Connect Your Local AI"
        className="gap-2"
      >
        <StatusDot tone={tone} label={statusText} />
        <Icon name="plug" className="h-3.5 w-3.5" />
        <span className="hidden whitespace-nowrap sm:inline">Connect Your Local AI</span>
      </Button>
      <IconButton
        label={drawers.layers ? 'Close layers panel' : 'Open layers panel'}
        icon="layers"
        active={drawers.layers}
        aria-expanded={drawers.layers}
        aria-pressed={undefined}
        aria-controls="layers-drawer"
        onClick={() => toggleDrawer('layers')}
        className="min-[900px]:hidden"
      />
    </header>
  );
}
