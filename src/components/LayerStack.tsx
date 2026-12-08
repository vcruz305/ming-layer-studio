import { useRef, useState, type KeyboardEvent, type DragEvent } from 'react';
import { useStudio } from '../state/store';
import { downloadBlob, exportLayerPng } from '../export';
import type { Layer, RenderMode } from '../types';
import { Icon } from './icons';
import { useGesture } from './hooks';
import { slugify } from './filename';
import { runJob } from './jobs';
import { IconButton, INPUT_CLASS, cx } from './ui';

const MODE_STYLE: Record<RenderMode, string> = {
  raster: 'bg-ink-600 text-ink-200',
  vector: 'bg-violet/25 text-violet-200',
  text: 'bg-accent/20 text-accent',
};

/** Pure: display rows are front-most first; the store's array is back-to-front. */
export function displayRows(layers: Layer[]): { layer: Layer; index: number }[] {
  return layers.map((layer, index) => ({ layer, index })).reverse();
}

export function LayerStack() {
  const doc = useStudio((s) => s.doc);
  const selectedId = useStudio((s) => s.selectedId);
  const select = useStudio((s) => s.select);
  const reorderLayer = useStudio((s) => s.reorderLayer);
  const updateLayer = useStudio((s) => s.updateLayer);
  const removeLayer = useStudio((s) => s.removeLayer);
  const duplicateLayer = useStudio((s) => s.duplicateLayer);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [dropAt, setDropAt] = useState<number | null>(null);

  if (!doc) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center p-6 text-center text-sm text-ink-500">
        <Icon name="layers" className="mb-2 h-6 w-6 text-ink-600" />
        No project open.
      </div>
    );
  }

  const rows = displayRows(doc.layers);

  const onDrop = (e: DragEvent, to: number) => {
    e.preventDefault();
    if (dragFrom !== null && dragFrom !== to) reorderLayer(dragFrom, to);
    setDragFrom(null);
    setDropAt(null);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-between gap-2 px-4 pt-3 pb-2">
        <h2 className="text-sm font-semibold text-ink-100">
          Layers <span className="ml-1 text-ink-500 tabular-nums">{doc.layers.length}</span>
        </h2>
        <span className="truncate text-[11px] text-ink-500">Top = front · Alt+↑↓ moves</span>
      </div>

      {rows.length === 0 ? (
        <div className="mx-4 mb-4 rounded-md border border-dashed border-ink-600 p-4 text-center text-xs text-ink-400">
          No layers yet. Decompose an image, add a text layer, or open a project.
        </div>
      ) : (
        <ul role="listbox" aria-label="Layers, front-most first" className="flex-1 space-y-px overflow-y-auto px-2 pb-2">
          {rows.map(({ layer, index }) => (
            <LayerRow
              key={layer.id}
              layer={layer}
              index={index}
              count={doc.layers.length}
              selected={layer.id === selectedId}
              dropping={dropAt === index && dragFrom !== null && dragFrom !== index}
              onSelect={() => select(layer.id)}
              onDragStart={(e) => {
                setDragFrom(index);
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', layer.id);
              }}
              onDragOver={(e) => {
                if (dragFrom === null) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                setDropAt(index);
              }}
              onDragEnd={() => {
                setDragFrom(null);
                setDropAt(null);
              }}
              onDrop={(e) => onDrop(e, index)}
              onReorder={(to) => reorderLayer(index, to)}
              onToggleVisible={() => updateLayer(layer.id, { visible: !layer.visible })}
              onToggleLock={() => updateLayer(layer.id, { locked: !layer.locked })}
              onRename={(name) => name.trim() && name !== layer.name && updateLayer(layer.id, { name: name.trim() })}
              onOpacity={(v) => updateLayer(layer.id, { opacity: v })}
              onDuplicate={() => duplicateLayer(layer.id)}
              onDelete={() => removeLayer(layer.id)}
              onDownload={() =>
                void runJob('export', `Exporting ${layer.name}`, () => exportLayerPng(doc, layer.id)).then((r) => {
                  if (r.ok) downloadBlob(r.value, `${slugify(doc.name)}-${String(index + 1).padStart(2, '0')}-${slugify(layer.name)}.png`);
                })
              }
            />
          ))}
        </ul>
      )}
    </div>
  );
}

interface RowProps {
  layer: Layer;
  index: number;
  count: number;
  selected: boolean;
  dropping: boolean;
  onSelect: () => void;
  onDragStart: (e: DragEvent) => void;
  onDragOver: (e: DragEvent) => void;
  onDragEnd: () => void;
  onDrop: (e: DragEvent) => void;
  onReorder: (to: number) => void;
  onToggleVisible: () => void;
  onToggleLock: () => void;
  onRename: (name: string) => void;
  onOpacity: (v: number) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onDownload: () => void;
}

/** Two lines so names keep their width at 300 px: identity + name on top, opacity + row actions below. */
function LayerRow(p: RowProps) {
  const { layer, index, count } = p;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(layer.name);
  const gesture = useGesture();
  const cancelRename = useRef(false);
  const mode: RenderMode = layer.text ? 'text' : layer.mode;
  const locked = layer.locked;
  const pct = Math.round(layer.opacity * 100);
  const actionClass = 'h-6 w-6 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 max-[899px]:opacity-100';

  const startRename = () => {
    setDraft(layer.name);
    setEditing(true);
  };

  // Only handle keys aimed at the row itself; the buttons and sliders inside keep their own keys.
  const onKey = (e: KeyboardEvent<HTMLLIElement>) => {
    if (editing || e.target !== e.currentTarget) return;
    if (e.altKey && e.key === 'ArrowUp' && index < count - 1 && !locked) {
      e.preventDefault();
      p.onReorder(index + 1);
    } else if (e.altKey && e.key === 'ArrowDown' && index > 0 && !locked) {
      e.preventDefault();
      p.onReorder(index - 1);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      p.onSelect();
    } else if (e.key === 'F2') {
      e.preventDefault();
      startRename();
    }
  };

  return (
    <li
      role="option"
      aria-selected={p.selected}
      aria-label={`${layer.name}, ${mode}${layer.visible ? '' : ', hidden'}${locked ? ', locked' : ''}`}
      tabIndex={0}
      draggable={!locked && !editing}
      onDragStart={p.onDragStart}
      onDragOver={p.onDragOver}
      onDragEnd={p.onDragEnd}
      onDrop={p.onDrop}
      onClick={p.onSelect}
      onKeyDown={onKey}
      className={cx(
        'group rounded-md border px-1.5 py-1 text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-accent/50',
        p.selected ? 'border-accent/50 bg-ink-700/80' : 'border-transparent hover:bg-ink-700/50',
        p.dropping && 'border-t-accent border-t-2',
        !layer.visible && 'opacity-60',
      )}
    >
      <div className="flex items-center gap-1">
        <span
          className={cx('flex h-6 w-3 shrink-0 items-center justify-center text-ink-500', locked ? 'opacity-30' : 'cursor-grab active:cursor-grabbing')}
          aria-hidden="true"
        >
          <Icon name="grip" className="h-3.5 w-3.5" />
        </span>
        <IconButton
          label={layer.visible ? `Hide ${layer.name}` : `Show ${layer.name}`}
          icon={layer.visible ? 'eye' : 'eyeOff'}
          className="h-6 w-6"
          onClick={(e) => {
            e.stopPropagation();
            p.onToggleVisible();
          }}
        />
        <IconButton
          label={locked ? `Unlock ${layer.name}` : `Lock ${layer.name}`}
          icon={locked ? 'lock' : 'unlock'}
          active={locked}
          className="h-6 w-6"
          onClick={(e) => {
            e.stopPropagation();
            p.onToggleLock();
          }}
        />
        <span className="flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded checker" aria-hidden="true">
          {layer.raster ? (
            <img src={layer.raster.url} alt="" className="h-full w-full object-contain" />
          ) : (
            <Icon name="text" className="h-4 w-4 text-accent" />
          )}
        </span>
        <div className="min-w-0 flex-1" onDoubleClick={(e) => { e.stopPropagation(); startRename(); }}>
          {editing ? (
            <input
              autoFocus
              aria-label={`Rename ${layer.name}`}
              className={cx(INPUT_CLASS, 'h-7 px-1.5 text-xs')}
              value={draft}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => setDraft(e.target.value)}
              onBlur={() => {
                if (!cancelRename.current) p.onRename(draft);
                cancelRename.current = false;
                setEditing(false);
              }}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                if (e.key === 'Escape') {
                  cancelRename.current = true;
                  setEditing(false);
                }
              }}
            />
          ) : (
            <span className="block truncate text-ink-100" title={`${layer.name} (double-click to rename)`}>
              {layer.name}
            </span>
          )}
        </div>
        {mode !== 'raster' && (
          <span className={cx('shrink-0 rounded px-1.5 py-px text-[10px] font-semibold uppercase', MODE_STYLE[mode])}>{mode}</span>
        )}
      </div>

      <div className="flex items-center gap-1 pt-0.5 pl-[6.5rem]">
        <input
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={layer.opacity}
          aria-label={`Opacity of ${layer.name}`}
          aria-valuetext={`${pct}%`}
          title={`Opacity ${pct}%`}
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
          onPointerDown={(e) => {
            e.stopPropagation();
            gesture.begin();
          }}
          onPointerUp={gesture.end}
          onPointerCancel={gesture.end}
          onBlur={gesture.end}
          onChange={(e) => p.onOpacity(Number(e.target.value))}
          className="h-1.5 min-w-0 flex-1 cursor-pointer accent-accent"
        />
        <span className="w-8 shrink-0 text-right text-[11px] tabular-nums text-ink-400">{pct}%</span>
        <IconButton
          label={`Duplicate ${layer.name}`}
          icon="copy"
          className={actionClass}
          onClick={(e) => {
            e.stopPropagation();
            p.onDuplicate();
          }}
        />
        <IconButton
          label={`Download ${layer.name} as PNG`}
          icon="download"
          className={actionClass}
          onClick={(e) => {
            e.stopPropagation();
            p.onDownload();
          }}
        />
        <IconButton
          label={locked ? `${layer.name} is locked` : `Delete ${layer.name}`}
          icon="trash"
          disabled={locked}
          className={cx(actionClass, 'hover:text-red-300')}
          onClick={(e) => {
            e.stopPropagation();
            p.onDelete();
          }}
        />
      </div>
    </li>
  );
}
