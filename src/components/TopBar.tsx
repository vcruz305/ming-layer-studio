import type { KeyboardEvent } from 'react';
import { useStudio } from '../state/store';
import type { Mode } from '../state/contract';
import { useConnection } from '../state/connection';
import { LogoMark, Icon, type IconName } from './icons';
import { Button, IconButton, StatusDot, cx } from './ui';
import { useUi } from './ui-store';
import { ProjectMenu } from './ProjectMenu';
import { PROJECT_NAME } from './links';

const MODES: { value: Mode; label: string; icon: IconName }[] = [
  { value: 'generate', label: 'Generate', icon: 'sparkle' },
  { value: 'decompose', label: 'Decompose', icon: 'layers' },
  { value: 'edit', label: 'Edit', icon: 'pointer' },
  { value: 'vectorize', label: 'Vectorize', icon: 'vector' },
];

export function TopBar() {
  const mode = useStudio((s) => s.mode);
  const setMode = useStudio((s) => s.setMode);
  const docName = useStudio((s) => s.doc?.name);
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

  const onTabKey = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const delta = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!delta) return;
    e.preventDefault();
    const next = MODES[(index + delta + MODES.length) % MODES.length];
    setMode(next.value);
    document.getElementById(`mode-tab-${next.value}`)?.focus();
  };

  return (
    <header className="flex h-14 shrink-0 items-center gap-2 border-b border-ink-700 bg-ink-850 px-3 sm:gap-3 sm:px-4">
      <IconButton
        label={drawers.tools ? 'Close tools panel' : 'Open tools panel'}
        icon="menu"
        active={drawers.tools}
        onClick={() => toggleDrawer('tools')}
        className="min-[900px]:hidden"
      />
      <div className="flex shrink-0 items-center gap-2">
        <LogoMark className="h-7 w-7" />
        <span className="hidden text-sm font-semibold tracking-tight text-ink-50 md:inline">{PROJECT_NAME}</span>
      </div>
      <span className="hidden h-5 w-px bg-ink-700 lg:block" aria-hidden="true" />
      <span className="hidden max-w-[12rem] truncate text-sm text-ink-300 xl:block" title={docName ?? 'No project open'}>
        {docName ?? 'No project open'}
      </span>

      <nav aria-label="Mode" className="min-w-0 flex-1 overflow-x-auto">
        <div role="tablist" aria-label="Editing mode" className="mx-auto flex w-max items-center gap-1 rounded-lg bg-ink-900 p-1">
          {MODES.map((m, i) => {
            const on = m.value === mode;
            return (
              <button
                key={m.value}
                id={`mode-tab-${m.value}`}
                type="button"
                role="tab"
                aria-selected={on}
                tabIndex={on ? 0 : -1}
                onClick={() => setMode(m.value)}
                onKeyDown={(e) => onTabKey(e, i)}
                className={cx(
                  'inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-sm font-medium whitespace-nowrap transition-colors sm:px-3',
                  on ? 'bg-ink-600 text-ink-50 shadow-sm' : 'text-ink-300 hover:bg-ink-700/60 hover:text-ink-100',
                )}
              >
                <Icon name={m.icon} className={cx('h-4 w-4', on ? 'text-accent' : 'text-ink-400')} />
                {m.label}
              </button>
            );
          })}
        </div>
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
        onClick={() => toggleDrawer('layers')}
        className="min-[900px]:hidden"
      />
    </header>
  );
}
