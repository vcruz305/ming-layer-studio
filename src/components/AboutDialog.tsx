import { useUi } from './ui-store';
import { LogoMark, Icon } from './icons';
import { AFFILIATION_NOTICE, DESIGN_MODEL, DESIGN_MODEL_URL, DOCS_README_URL, LAYER_MODEL, LAYER_MODEL_URL, LICENSE_NOTICE, PROJECT_NAME, REPO_URL, TAGLINE } from './links';
import { Kbd, Modal } from './ui';

const SHORTCUTS: [string[], string][] = [
  [['V'], 'Edit (move) tool'],
  [['B'], 'Box tool in Decompose'],
  [['E'], 'Toggle explode view'],
  [['0'], 'Fit to view'],
  [['Ctrl/⌘', 'Z'], 'Undo (add Shift to redo)'],
  [['Ctrl/⌘', 'D'], 'Duplicate selected layer'],
  [['Del'], 'Delete selected layer'],
  [['Ctrl/⌘', 'S'], 'Save project'],
  [['Alt', '↑↓'], 'Move selected layer in the stack'],
];

export function AboutDialog() {
  const open = useUi((s) => s.dialog === 'about');
  const closeDialog = useUi((s) => s.closeDialog);
  return (
    <Modal open={open} onClose={closeDialog} title={`About ${PROJECT_NAME}`} width="max-w-xl">
      <div className="flex flex-col gap-5 text-sm text-ink-300">
        <div className="flex items-center gap-3">
          <LogoMark className="h-12 w-12" />
          <div>
            <p className="text-base font-semibold text-ink-50">{PROJECT_NAME}</p>
            <p className="text-accent">{TAGLINE}</p>
          </div>
        </div>

        <p>
          A browser-based layer editor for Ming-Image models that you run yourself. Images are processed on your own hardware; this app never uploads them anywhere else.
        </p>

        <div className="rounded-md border border-ink-600 bg-ink-900 p-3 text-xs text-ink-300">
          <strong className="text-ink-100">{AFFILIATION_NOTICE}</strong>
          <br />
          {LICENSE_NOTICE}
        </div>

        <div>
          <h3 className="mb-2 text-xs font-semibold tracking-wider text-ink-400 uppercase">Models</h3>
          <ul className="flex flex-col gap-1.5">
            <li>
              <a className="inline-flex items-center gap-1.5 text-accent hover:underline" href={DESIGN_MODEL_URL} target="_blank" rel="noreferrer">
                {DESIGN_MODEL} <Icon name="external" className="h-3.5 w-3.5" />
              </a>
            </li>
            <li>
              <a className="inline-flex items-center gap-1.5 text-accent hover:underline" href={LAYER_MODEL_URL} target="_blank" rel="noreferrer">
                {LAYER_MODEL} <Icon name="external" className="h-3.5 w-3.5" />
              </a>
            </li>
          </ul>
        </div>

        <div className="flex flex-wrap gap-4">
          <a className="inline-flex items-center gap-1.5 text-ink-200 hover:text-ink-50 hover:underline" href={REPO_URL} target="_blank" rel="noreferrer">
            Source code <Icon name="external" className="h-3.5 w-3.5" />
          </a>
          <a className="inline-flex items-center gap-1.5 text-ink-200 hover:text-ink-50 hover:underline" href={DOCS_README_URL} target="_blank" rel="noreferrer">
            Documentation <Icon name="external" className="h-3.5 w-3.5" />
          </a>
        </div>

        <div>
          <h3 className="mb-2 text-xs font-semibold tracking-wider text-ink-400 uppercase">Keyboard shortcuts</h3>
          <dl className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-1.5 text-xs">
            {SHORTCUTS.map(([keys, text]) => (
              <div key={text} className="contents">
                <dt className="flex gap-1 whitespace-nowrap">
                  {keys.map((k) => (
                    <Kbd key={k}>{k}</Kbd>
                  ))}
                </dt>
                <dd>{text}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </Modal>
  );
}
