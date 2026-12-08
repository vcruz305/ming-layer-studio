import { useRef, useState, useEffect } from 'react';
import { useStudio } from '../state/store';
import { runExport, type ExportAction } from './exportActions';
import { Icon, type IconName } from './icons';
import { cx } from './ui';

interface MenuItem {
  action: ExportAction;
  label: string;
  hint: string;
  icon: IconName;
  needsDoc: boolean;
  recommended?: boolean;
}

const PROJECT_ITEMS: MenuItem[] = [
  { action: 'open-image', label: 'Open image…', hint: 'PNG, JPG or WebP up to 25 MB', icon: 'image', needsDoc: false },
  { action: 'open-project', label: 'Open project…', hint: 'Load a .mlsproj file', icon: 'folder', needsDoc: false },
  { action: 'save-project', label: 'Save project', hint: '.mlsproj, Ctrl/Cmd+S', icon: 'save', needsDoc: true },
];

const EXPORT_ITEMS: MenuItem[] = [
  { action: 'svg-hybrid', label: 'Hybrid SVG', hint: 'Recommended: vector where it works, photos stay raster', icon: 'vector', needsDoc: true, recommended: true },
  { action: 'svg-raster', label: 'Layered SVG (raster)', hint: 'Every layer embedded as a PNG', icon: 'layers', needsDoc: true },
  { action: 'svg-vector', label: 'Full vector SVG', hint: 'Traced paths only; photographic layers lose fidelity', icon: 'pencil', needsDoc: true },
  { action: 'png-flat', label: 'Flattened PNG', hint: 'Composite of visible layers', icon: 'download', needsDoc: true },
  { action: 'png-layers', label: 'Layer PNGs', hint: 'One PNG per layer (separate downloads)', icon: 'download', needsDoc: true },
  { action: 'zip', label: 'ZIP bundle', hint: 'Source, layers, SVGs and manifest.json', icon: 'folder', needsDoc: true },
  { action: 'ora', label: 'OpenRaster (.ora)', hint: 'Layered file for other editors', icon: 'layers', needsDoc: true },
];

export function ProjectMenu() {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const hasDoc = useStudio((s) => s.doc !== null);
  const hasLayers = useStudio((s) => (s.doc?.layers.length ?? 0) > 0);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const choose = (item: MenuItem) => {
    setOpen(false);
    void runExport(item.action);
  };

  const renderItem = (item: MenuItem) => {
    const disabled = item.needsDoc && !hasDoc;
    return (
      <button
        key={item.action}
        type="button"
        role="menuitem"
        disabled={disabled}
        onClick={() => choose(item)}
        className="flex w-full items-start gap-3 rounded-md px-2.5 py-2 text-left transition-colors hover:bg-ink-700 focus:bg-ink-700 focus:outline-none disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent"
      >
        <Icon name={item.icon} className="mt-0.5 h-4 w-4 shrink-0 text-ink-300" />
        <span className="min-w-0">
          <span className="flex items-center gap-2 text-sm font-medium text-ink-100">
            {item.label}
            {item.recommended && <span className="rounded bg-accent/15 px-1.5 text-[10px] font-semibold text-accent uppercase">Recommended</span>}
          </span>
          <span className="block text-xs text-ink-400">{item.hint}</span>
        </span>
      </button>
    );
  };

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={cx(
          'inline-flex h-8 items-center gap-1.5 rounded-md border border-ink-600 px-2.5 text-xs font-medium text-ink-100 transition-colors hover:border-ink-500 hover:bg-ink-700',
          open && 'bg-ink-700',
        )}
      >
        <Icon name="save" className="h-3.5 w-3.5" />
        <span className="hidden sm:inline">Project &amp; export</span>
        <span className="sm:hidden">Export</span>
        <Icon name="chevronDown" className="h-3.5 w-3.5 text-ink-400" />
      </button>
      {open && (
        <div
          role="menu"
          aria-label="Project and export"
          className="absolute right-0 z-40 mt-1.5 max-h-[70vh] w-80 overflow-y-auto rounded-lg border border-ink-600 bg-ink-800 p-1.5 shadow-2xl shadow-black/50"
        >
          <div className="px-2.5 pt-1.5 pb-1 text-[11px] font-semibold tracking-wider text-ink-400 uppercase">Project</div>
          {PROJECT_ITEMS.map(renderItem)}
          <div className="my-1.5 border-t border-ink-700" />
          <div className="px-2.5 pt-1 pb-1 text-[11px] font-semibold tracking-wider text-ink-400 uppercase">Export</div>
          {EXPORT_ITEMS.map(renderItem)}
          {!hasLayers && hasDoc && <p className="px-2.5 pt-2 pb-1 text-xs text-ink-500">No layers yet: exports contain the source image only.</p>}
          <p className="px-2.5 pt-2 pb-1 text-[11px] leading-snug text-ink-500">Exports are generated in your browser. Endpoints and API keys are never included.</p>
        </div>
      )}
    </div>
  );
}
