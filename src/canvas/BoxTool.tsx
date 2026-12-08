// Bounding-box tool for Decompose mode (owner A3). Lives inside the workspace stage, so its
// coordinates are doc px; zoom/pan/letterboxing are applied by the stage transform and the
// on-screen rect of this overlay (clientToDoc).
import { useRef, useState } from 'react';
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react';
import { useStudio } from '../state/store';
import type { DraftBox } from '../state/contract';
import type { Rect } from '../types';
import { clientToDoc, type Pt } from './coords';
import { addBoxOnTop, MIN_BOX_PX, moveRect, newBoxId, normalizeRect, removeBox, resizeRect, type HandleDir } from './boxes';
import { isSpaceHeld } from './interaction';

type Drag =
  | { kind: 'draw'; start: Pt }
  | { kind: 'move'; id: string; start: Pt; orig: Rect }
  | { kind: 'resize'; id: string; dir: HandleDir; orig: Rect };

const HANDLES: { dir: HandleDir; left: string; top: string; cursor: string }[] = [
  { dir: 'nw', left: '0%', top: '0%', cursor: 'nwse-resize' },
  { dir: 'n', left: '50%', top: '0%', cursor: 'ns-resize' },
  { dir: 'ne', left: '100%', top: '0%', cursor: 'nesw-resize' },
  { dir: 'e', left: '100%', top: '50%', cursor: 'ew-resize' },
  { dir: 'se', left: '100%', top: '100%', cursor: 'nwse-resize' },
  { dir: 's', left: '50%', top: '100%', cursor: 'ns-resize' },
  { dir: 'sw', left: '0%', top: '100%', cursor: 'nesw-resize' },
  { dir: 'w', left: '0%', top: '50%', cursor: 'ew-resize' },
];

function capture(el: Element | null, pointerId: number): void {
  try {
    el?.setPointerCapture(pointerId);
  } catch {
    // Synthetic events (tests) may not have an active pointer; dragging still works without capture.
  }
}

export function BoxTool() {
  const doc = useStudio((s) => s.doc);
  const boxes = useStudio((s) => s.boxes);
  const zoom = useStudio((s) => s.view.zoom);
  const rootRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<Drag | null>(null);
  const [draft, setDraft] = useState<Rect | null>(null);

  if (!doc) return null;
  const W = doc.width;
  const H = doc.height;

  const toDoc = (cx: number, cy: number): Pt => {
    const el = rootRef.current;
    if (!el) return { x: 0, y: 0 };
    return clientToDoc(cx, cy, el.getBoundingClientRect(), W, H);
  };

  const write = (fn: (bs: DraftBox[]) => DraftBox[]) => {
    const st = useStudio.getState();
    st.setBoxes(fn(st.boxes));
  };

  const onRootDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || isSpaceHeld()) return; // let the viewport pan
    e.stopPropagation();
    const p = toDoc(e.clientX, e.clientY);
    dragRef.current = { kind: 'draw', start: p };
    setDraft({ x: p.x, y: p.y, w: 0, h: 0 });
    capture(rootRef.current, e.pointerId);
  };

  const onBoxDown = (e: ReactPointerEvent<HTMLDivElement>, box: DraftBox) => {
    if (e.button !== 0 || isSpaceHeld()) return;
    e.stopPropagation();
    dragRef.current = { kind: 'move', id: box.id, start: toDoc(e.clientX, e.clientY), orig: box.rect };
    capture(e.currentTarget, e.pointerId);
  };

  const onHandleDown = (e: ReactPointerEvent<HTMLDivElement>, box: DraftBox, dir: HandleDir) => {
    if (e.button !== 0 || isSpaceHeld()) return;
    e.stopPropagation();
    dragRef.current = { kind: 'resize', id: box.id, dir, orig: box.rect };
    capture(e.currentTarget, e.pointerId);
  };

  const onMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d) return;
    const p = toDoc(e.clientX, e.clientY);
    if (d.kind === 'draw') {
      setDraft(normalizeRect(d.start, p, W, H));
    } else if (d.kind === 'move') {
      const r = moveRect(d.orig, p.x - d.start.x, p.y - d.start.y, W, H);
      write((bs) => bs.map((b) => (b.id === d.id ? { ...b, rect: r } : b)));
    } else {
      const r = resizeRect(d.orig, d.dir, p, W, H);
      write((bs) => bs.map((b) => (b.id === d.id ? { ...b, rect: r } : b)));
    }
  };

  const onUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    dragRef.current = null;
    if (!d) return;
    if (d.kind === 'draw') {
      setDraft(null);
      const rect = normalizeRect(d.start, toDoc(e.clientX, e.clientY), W, H);
      if (rect.w >= MIN_BOX_PX && rect.h >= MIN_BOX_PX) {
        write((bs) => addBoxOnTop(bs, { id: newBoxId(), name: `object ${bs.length + 1}`, rect, order: 0 }));
      }
    }
  };

  const onCancel = () => {
    dragRef.current = null;
    setDraft(null);
  };

  const cell = 1 / zoom; // one screen px expressed in doc units
  const label: CSSProperties = {
    position: 'absolute',
    left: 0,
    bottom: '100%',
    transform: `scale(${cell})`,
    transformOrigin: '0 100%',
    display: 'flex',
    alignItems: 'center',
    gap: 6,
    padding: '3px 6px',
    borderRadius: 4,
    background: 'rgba(13,13,16,0.94)',
    border: '1px solid #2dd4bf',
    color: '#e4e4e7',
    fontSize: 12,
    lineHeight: 1.2,
    whiteSpace: 'nowrap',
    pointerEvents: 'auto',
    cursor: 'default',
  };

  return (
    <div
      ref={rootRef}
      data-boxtool=""
      className="absolute inset-0"
      style={{ cursor: 'crosshair', touchAction: 'none' }}
      onPointerDown={onRootDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onCancel}
    >
      {boxes.map((b) => (
        <div
          key={b.id}
          data-box={b.id}
          onPointerDown={(e) => onBoxDown(e, b)}
          style={{
            position: 'absolute',
            left: b.rect.x,
            top: b.rect.y,
            width: b.rect.w,
            height: b.rect.h,
            boxSizing: 'border-box',
            border: `${2 * cell}px solid #2dd4bf`,
            background: 'rgba(45,212,191,0.10)',
            cursor: 'move',
          }}
        >
          <div
            style={label}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <span style={{ color: '#2dd4bf', fontVariantNumeric: 'tabular-nums' }}>#{b.order}</span>
            <input
              aria-label="Box name"
              value={b.name}
              onChange={(e) => {
                const name = e.target.value;
                write((bs) => bs.map((x) => (x.id === b.id ? { ...x, name } : x)));
              }}
              style={{
                background: 'transparent',
                border: 0,
                outline: 'none',
                color: 'inherit',
                font: 'inherit',
                width: Math.max(64, b.name.length * 7.5),
              }}
            />
            <button
              type="button"
              aria-label="Delete box"
              onClick={() => write((bs) => removeBox(bs, b.id))}
              style={{ background: 'transparent', border: 0, color: '#a1a1aa', cursor: 'pointer', font: 'inherit', padding: 0 }}
            >
              ×
            </button>
          </div>
          {HANDLES.map((h) => (
            <div
              key={h.dir}
              data-dir={h.dir}
              onPointerDown={(e) => onHandleDown(e, b, h.dir)}
              style={{
                position: 'absolute',
                left: h.left,
                top: h.top,
                width: 9 * cell,
                height: 9 * cell,
                transform: 'translate(-50%, -50%)',
                background: '#0d0d10',
                border: `${1.5 * cell}px solid #2dd4bf`,
                boxSizing: 'border-box',
                cursor: h.cursor,
              }}
            />
          ))}
        </div>
      ))}
      {draft && draft.w > 0 && draft.h > 0 && (
        <div
          style={{
            position: 'absolute',
            left: draft.x,
            top: draft.y,
            width: draft.w,
            height: draft.h,
            boxSizing: 'border-box',
            border: `${2 * cell}px dashed #2dd4bf`,
            background: 'rgba(45,212,191,0.06)',
            pointerEvents: 'none',
          }}
        />
      )}
    </div>
  );
}
