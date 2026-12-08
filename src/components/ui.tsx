import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react';
import { Icon, type IconName } from './icons';

export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ');
}

export const INPUT_CLASS =
  'h-9 w-full min-w-0 rounded-md border border-ink-600 bg-ink-900 px-2.5 text-sm text-ink-100 placeholder:text-ink-500 hover:border-ink-500 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/30 disabled:cursor-not-allowed disabled:opacity-50';
export const TEXTAREA_CLASS = cx(INPUT_CLASS, 'h-auto min-h-20 resize-y py-2 leading-relaxed');
export const SELECT_CLASS = cx(INPUT_CLASS, 'pr-8');

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
type ButtonSize = 'sm' | 'md' | 'lg';

const BUTTON_BASE =
  'inline-flex shrink-0 items-center justify-center gap-2 rounded-md font-medium whitespace-nowrap select-none transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50';
const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary: 'bg-accent text-ink-950 hover:bg-accent-strong',
  secondary: 'border border-ink-600 bg-ink-700 text-ink-100 hover:border-ink-500 hover:bg-ink-600',
  ghost: 'text-ink-200 hover:bg-ink-700 hover:text-ink-50',
  danger: 'border border-red-500/30 bg-red-500/15 text-red-200 hover:bg-red-500/25',
};
const BUTTON_SIZES: Record<ButtonSize, string> = {
  sm: 'h-8 px-2.5 text-xs',
  md: 'h-9 px-3.5 text-sm',
  lg: 'h-12 px-6 text-base',
};

export function Button({
  variant = 'secondary',
  size = 'md',
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; size?: ButtonSize }) {
  return (
    <button type="button" {...props} className={cx(BUTTON_BASE, BUTTON_VARIANTS[variant], BUTTON_SIZES[size], className)} />
  );
}

export function IconButton({
  label,
  icon,
  active,
  className,
  ...props
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> & { label: string; icon: IconName; active?: boolean }) {
  // Callers may pass their own h-/w- classes; the default 32px box only applies when they don't.
  const sized = /(^|\s)(h|w)-\d/.test(className ?? '');
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={active}
      {...props}
      className={cx(
        'inline-flex shrink-0 items-center justify-center rounded-md text-ink-300 transition-colors hover:bg-ink-700 hover:text-ink-50 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent',
        !sized && 'h-8 w-8',
        active && 'bg-ink-700 text-accent',
        className,
      )}
    >
      <Icon name={icon} className="h-4 w-4" />
    </button>
  );
}

export function Field({
  label,
  hint,
  children,
  className,
}: {
  label: ReactNode;
  hint?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={cx('flex min-w-0 flex-col gap-1.5', className)}>
      <span className="text-xs font-medium text-ink-300">{label}</span>
      {children}
      {hint && <span className="text-xs leading-snug text-ink-400">{hint}</span>}
    </label>
  );
}

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2 pb-2">
      <h3 className="text-[11px] font-semibold tracking-wider text-ink-400 uppercase">{children}</h3>
      {action}
    </div>
  );
}

/** Text-like number input that commits on blur/Enter (one undo step per commit). */
export function NumberInput({
  value,
  onCommit,
  min,
  max,
  step = 1,
  decimals,
  className,
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type' | 'min' | 'max' | 'step' | 'onBlur'> & {
  value: number;
  onCommit: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  decimals?: number;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const dp = decimals ?? (step >= 1 ? 0 : (String(step).split('.')[1]?.length ?? 2));
  const shown = draft ?? (Number.isFinite(value) ? value.toFixed(dp) : '');

  const commit = () => {
    if (draft === null) return;
    const n = parseFloat(draft);
    setDraft(null);
    if (!Number.isFinite(n)) return;
    let v = n;
    if (min !== undefined) v = Math.max(min, v);
    if (max !== undefined) v = Math.min(max, v);
    if (v !== value) onCommit(v);
  };

  return (
    <input
      type="number"
      inputMode="decimal"
      min={min}
      max={max}
      step={step}
      {...rest}
      value={shown}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit();
        if (e.key === 'Escape') setDraft(null);
      }}
      className={cx(INPUT_CLASS, 'tabular-nums', className)}
    />
  );
}

export function RangeInput({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input type="range" {...props} className={cx('h-1.5 w-full cursor-pointer accent-accent', className)} />;
}

export function Checkbox({
  label,
  className,
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & { label: ReactNode }) {
  return (
    <label className={cx('flex items-center gap-2 text-sm text-ink-200', props.disabled && 'opacity-50', className)}>
      <input type="checkbox" {...props} className="h-4 w-4 cursor-pointer accent-accent disabled:cursor-not-allowed" />
      <span>{label}</span>
    </label>
  );
}

export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled,
  className,
}: {
  label: string;
  value: T;
  options: { value: T; label: ReactNode; title?: string; disabled?: boolean }[];
  onChange: (v: T) => void;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className={cx('inline-flex flex-wrap rounded-md border border-ink-600 bg-ink-900 p-0.5', className)}>
      {options.map((o) => {
        const on = o.value === value;
        const off = disabled || o.disabled;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            title={o.title}
            disabled={off}
            onClick={() => onChange(o.value)}
            className={cx(
              'h-7 rounded px-2.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40',
              on ? 'bg-ink-600 text-ink-50 shadow-sm' : 'text-ink-300 hover:text-ink-100',
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export function Disclosure({ title, children, defaultOpen = false }: { title: ReactNode; children: ReactNode; defaultOpen?: boolean }) {
  return (
    <details className="group rounded-md border border-ink-700 bg-ink-900/60" open={defaultOpen}>
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-sm font-medium text-ink-200 hover:text-ink-50 [&::-webkit-details-marker]:hidden">
        {title}
        <Icon name="chevronDown" className="h-4 w-4 shrink-0 text-ink-400 transition-transform group-open:rotate-180" />
      </summary>
      <div className="border-t border-ink-700 px-3 py-3 text-sm text-ink-300">{children}</div>
    </details>
  );
}

const NOTICE_TONES = {
  info: 'border-violet/40 bg-violet/10 text-ink-100',
  ok: 'border-accent/40 bg-accent/10 text-ink-100',
  warn: 'border-amber-400/40 bg-amber-400/10 text-amber-50',
  error: 'border-red-500/40 bg-red-500/10 text-red-50',
} as const;
const NOTICE_ICONS: Record<keyof typeof NOTICE_TONES, IconName> = { info: 'info', ok: 'check', warn: 'alert', error: 'alert' };

export function Notice({
  tone = 'info',
  title,
  children,
  action,
  className,
}: {
  tone?: keyof typeof NOTICE_TONES;
  title?: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={cx('flex gap-2.5 rounded-md border p-3 text-sm', NOTICE_TONES[tone], className)}>
      <Icon name={NOTICE_ICONS[tone]} className="mt-0.5 h-4 w-4 shrink-0 opacity-90" />
      <div className="min-w-0 flex-1 space-y-1">
        {title && <div className="font-semibold">{title}</div>}
        {children && <div className="text-ink-200 [overflow-wrap:anywhere]">{children}</div>}
        {action && <div className="pt-1">{action}</div>}
      </div>
    </div>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <span aria-hidden="true" className={cx('inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent', className)} />;
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded border border-ink-600 bg-ink-900 px-1 py-px font-mono text-[10px] text-ink-300">{children}</kbd>;
}

export function Badge({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span className={cx('inline-flex items-center rounded bg-ink-700 px-1.5 py-px text-[10px] leading-4 font-semibold tracking-wide text-ink-300 uppercase', className)}>
      {children}
    </span>
  );
}

export function StatusDot({ tone, label }: { tone: 'ok' | 'bad' | 'idle' | 'busy'; label?: string }) {
  const color = { ok: 'bg-accent', bad: 'bg-red-400', idle: 'bg-ink-400', busy: 'bg-violet-soft animate-pulse' }[tone];
  return <span aria-label={label} role={label ? 'img' : undefined} className={cx('inline-block h-2 w-2 shrink-0 rounded-full', color)} />;
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  width = 'max-w-lg',
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  width?: string;
}) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    panelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        closeRef.current();
        return;
      }
      if (e.key === 'Tab' && panelRef.current) {
        const items = Array.from(panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE));
        if (items.length === 0) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      previous?.focus?.();
    };
  }, [open]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-[2px]" onClick={onClose} aria-hidden="true" />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={cx('relative flex max-h-full w-full flex-col overflow-hidden rounded-xl border border-ink-600 bg-ink-800 shadow-2xl shadow-black/50 outline-none', width)}
      >
        <div className="flex items-center justify-between gap-3 border-b border-ink-700 px-5 py-3.5">
          <h2 id={titleId} className="text-base font-semibold text-ink-50">
            {title}
          </h2>
          <IconButton label="Close dialog" icon="close" onClick={onClose} />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="flex flex-wrap items-center justify-end gap-2 border-t border-ink-700 bg-ink-850 px-5 py-3">{footer}</div>}
      </div>
    </div>
  );
}
