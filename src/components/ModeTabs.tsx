import type { KeyboardEvent } from 'react';
import { useStudio } from '../state/store';
import type { Mode } from '../state/contract';
import { Icon, type IconName } from './icons';
import { cx } from './ui';

export const MODES: { value: Mode; label: string; icon: IconName }[] = [
  { value: 'generate', label: 'Generate', icon: 'sparkle' },
  { value: 'decompose', label: 'Decompose', icon: 'layers' },
  { value: 'edit', label: 'Edit', icon: 'pointer' },
  { value: 'vectorize', label: 'Vectorize', icon: 'vector' },
];

/**
 * Mode switcher. `bar` is the compact inline tablist used in the header at md+;
 * `block` is an equal-width row used at the top of the mobile tools drawer, where the
 * header is too crowded to show all four tabs.
 */
export function ModeTabs({ variant = 'bar', idPrefix = 'mode-tab' }: { variant?: 'bar' | 'block'; idPrefix?: string }) {
  const mode = useStudio((s) => s.mode);
  const setMode = useStudio((s) => s.setMode);
  const block = variant === 'block';

  const onTabKey = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const delta = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!delta) return;
    e.preventDefault();
    const next = MODES[(index + delta + MODES.length) % MODES.length];
    setMode(next.value);
    document.getElementById(`${idPrefix}-${next.value}`)?.focus();
  };

  return (
    <div
      role="tablist"
      aria-label="Editing mode"
      className={cx(
        block ? 'grid w-full grid-cols-4 gap-1 rounded-lg bg-ink-900 p-1' : 'mx-auto flex w-max items-center gap-1 rounded-lg bg-ink-900 p-1',
      )}
    >
      {MODES.map((m, i) => {
        const on = m.value === mode;
        return (
          <button
            key={m.value}
            id={`${idPrefix}-${m.value}`}
            type="button"
            role="tab"
            aria-selected={on}
            tabIndex={on ? 0 : -1}
            onClick={() => setMode(m.value)}
            onKeyDown={(e) => onTabKey(e, i)}
            className={cx(
              'inline-flex items-center rounded-md font-medium whitespace-nowrap transition-colors',
              block ? 'h-12 flex-col justify-center gap-0.5 px-1 text-[11px]' : 'h-8 gap-1.5 px-2.5 text-sm sm:px-3',
              on ? 'bg-ink-600 text-ink-50 shadow-sm' : 'text-ink-300 hover:bg-ink-700/60 hover:text-ink-100',
            )}
          >
            <Icon name={m.icon} className={cx(block ? 'h-4 w-4' : 'h-4 w-4', on ? 'text-accent' : 'text-ink-400')} />
            {m.label}
          </button>
        );
      })}
    </div>
  );
}
