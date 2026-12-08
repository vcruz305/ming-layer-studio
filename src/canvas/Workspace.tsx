// Centre canvas (owner A3): checkerboard stage, zoom/pan, select/move/rotate/scale, source wipe,
// exploded 3D view and the Decompose box overlay. DOM/CSS renderer: every layer is an absolutely
// positioned element inside one stage whose CSS transform is `translate(pan) scale(zoom)`.
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react';
import { useStudio, zoomStudioAbout } from '../state/store';
import type { Layer, Rect, Transform } from '../types';
import { clampZoom, screenToDoc, zoomAbout, type Pt } from './coords';
import {
  angleDeg, explodeTransform, gizmoOf, layerCss, moveTransform, oppositeCornerWorld,
  pickLayer, rotateTransform, scaleFromCorner, type AlphaMask, type CornerName,
} from './geometry';
import { loadAlphaMask, peekAlphaMask } from './images';
import { tintedObjectUrl } from './render';
import { BoxTool } from './BoxTool';
import { isSpaceHeld, trackSpaceKey } from './interaction';

type Gesture =
  | { kind: 'pan'; sx: number; sy: number; panX: number; panY: number }
  | { kind: 'move'; id: string; t0: Transform; p0: Pt }
  | { kind: 'rotate'; id: string; t0: Transform; center: Pt; a0: number }
  | { kind: 'scale'; id: string; t0: Transform; bounds: Rect; corner: CornerName; anchor: Pt }
  | { kind: 'wipe' }
  | { kind: 'pinch'; dist: number; mid: Pt };

const CORNER_NAMES: readonly string[] = ['nw', 'ne', 'se', 'sw'];
const CORNER_CURSOR: Record<CornerName, string> = {
  nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize',
};
/** Two-tone checkerboard drawn in doc px (tile = 2 cells). */
const CHECKER = 'conic-gradient(#2a2a32 0deg 90deg, #1d1d24 90deg 180deg, #2a2a32 180deg 270deg, #1d1d24 270deg 360deg)';
const EXPLODE_ACCENT = '#2dd4bf';
const SELECT_ACCENT = '#8b5cf6';

function capture(el: Element | null, pointerId: number): void {
  try {
    el?.setPointerCapture(pointerId);
  } catch {
    // Synthetic pointer events without an active pointer; gestures still run.
  }
}

/** Tinted raster URL (cached); falls back to the untinted raster while the tint is computed. */
function useTintedUrl(layer: Layer): string | undefined {
  const url = layer.raster?.url;
  const w = layer.raster?.width ?? 0;
  const h = layer.raster?.height ?? 0;
  const tint = layer.tint ?? null;
  const key = tint && url ? `${url}|${tint}|${w}x${h}` : null;
  // The result is tagged with its key, so a stale tint is never shown for a new colour.
  const [done, setDone] = useState<{ key: string; url: string } | null>(null);
  useEffect(() => {
    if (!key || !url || !tint) return;
    let alive = true;
    tintedObjectUrl(url, w, h, tint).then(
      (u) => { if (alive) setDone({ key, url: u }); },
      () => undefined, // keep showing the untinted raster
    );
    return () => {
      alive = false;
    };
  }, [key, url, w, h, tint]);
  if (!tint) return url;
  return done && done.key === key ? done.url : url;
}

function LayerContent({ layer }: { layer: Layer }) {
  const src = useTintedUrl(layer);
  if (layer.mode === 'text' && layer.text) {
    const t = layer.text;
    return (
      <div
        style={{
          width: '100%', height: '100%', overflow: 'hidden', whiteSpace: 'pre', pointerEvents: 'none',
          color: t.color, fontFamily: t.fontFamily, fontSize: t.fontSize, fontWeight: t.fontWeight,
          textAlign: t.align, letterSpacing: t.letterSpacing, lineHeight: 1.2,
        }}
      >
        {t.text}
      </div>
    );
  }
  if (layer.mode === 'vector' && layer.vector) {
    return (
      <svg
        viewBox={`0 0 ${layer.bounds.w} ${layer.bounds.h}`}
        preserveAspectRatio="none"
        width="100%"
        height="100%"
        style={{ display: 'block', pointerEvents: 'none', overflow: 'hidden' }}
        dangerouslySetInnerHTML={{ __html: layer.vector.markup }}
      />
    );
  }
  if (!src) return null;
  return (
    <img
      src={src}
      alt=""
      draggable={false}
      style={{ display: 'block', width: '100%', height: '100%', pointerEvents: 'none' }}
    />
  );
}

interface LayerNodeProps {
  layer: Layer;
  index: number;
  count: number;
  exploded: number;
  docMax: number;
  selected: boolean;
  dragging: boolean;
}

const LayerNode = memo(function LayerNode({ layer, index, count, exploded, docMax, selected, dragging }: LayerNodeProps) {
  const b = layer.bounds;
  const explode = explodeTransform(index, count, exploded, docMax);
  const own = layerCss(layer.transform);
  const transform = explode === 'none' ? own : `${explode} ${own}`;
  const isExploded = exploded > 0;
  const style: CSSProperties = {
    position: 'absolute',
    left: b.x,
    top: b.y,
    width: b.w,
    height: b.h,
    transform,
    transformOrigin: '50% 50%',
    opacity: layer.opacity,
    pointerEvents: isExploded ? 'auto' : 'none',
    transition: dragging ? 'none' : 'transform 220ms cubic-bezier(0.2, 0.7, 0.2, 1)',
    willChange: isExploded ? 'transform' : undefined,
  };
  if (isExploded) {
    style.outline = selected ? `2px solid ${SELECT_ACCENT}` : `1px solid rgba(45, 212, 191, 0.75)`;
    style.filter = `drop-shadow(0 ${docMax * 0.02}px ${docMax * 0.03}px rgba(0, 0, 0, 0.55))`;
  }
  return (
    <div data-layer-id={layer.id} style={style}>
      <LayerContent layer={layer} />
      {isExploded && (
        <span
          style={{
            position: 'absolute',
            left: 0,
            bottom: '100%',
            marginBottom: docMax * 0.012,
            padding: '2px 8px',
            borderLeft: `2px solid ${selected ? SELECT_ACCENT : EXPLODE_ACCENT}`,
            borderRadius: 3,
            background: 'rgba(10, 10, 14, 0.8)',
            color: selected ? '#ddd6fe' : '#e4e4e7',
            fontSize: Math.max(16, docMax / 40),
            whiteSpace: 'nowrap',
            pointerEvents: 'none',
          }}
        >
          {layer.name}
        </span>
      )}
    </div>
  );
});

export function Workspace() {
  const doc = useStudio((s) => s.doc);
  const view = useStudio((s) => s.view);
  const selectedId = useStudio((s) => s.selectedId);
  const mode = useStudio((s) => s.mode);
  const vpRef = useRef<HTMLDivElement>(null);
  const gestureRef = useRef<Gesture | null>(null);
  const pointersRef = useRef(new Map<number, Pt>()); // client px
  const [dragging, setDragging] = useState(false);
  const [split, setSplit] = useState(0.5);
  const [maskTick, setMaskTick] = useState(0);
  const docId = doc?.id ?? null;

  useEffect(() => trackSpaceKey(), []);

  // Fit a newly loaded doc to the viewport; record the viewport size before any doc exists.
  useEffect(() => {
    const el = vpRef.current;
    if (!el) return;
    // Skip while the viewport has no layout size (hidden tab, first paint): fitting to 0 px is meaningless.
    if (docId && el.clientWidth > 0 && el.clientHeight > 0) useStudio.getState().fitToView(el.clientWidth, el.clientHeight);
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => {
      if (!useStudio.getState().doc) useStudio.getState().fitToView(el.clientWidth, el.clientHeight);
    });
    ro?.observe(el);
    return () => ro?.disconnect();
  }, [docId]);

  // Alpha masks for pixel-accurate picking; re-render once they arrive.
  useEffect(() => {
    if (!doc) return;
    let alive = true;
    for (const l of doc.layers) {
      const url = l.raster?.url;
      if (!url || peekAlphaMask(url)) continue;
      loadAlphaMask(url).then(
        () => { if (alive) setMaskTick((n) => n + 1); },
        () => undefined,
      );
    }
    return () => {
      alive = false;
    };
  }, [doc]);
  void maskTick;

  // Wheel: zoom about the cursor (ctrl = pinch); shift+wheel pans. Must be non-passive.
  useEffect(() => {
    const el = vpRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      const st = useStudio.getState();
      if (!st.doc) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const unit = e.deltaMode === 1 ? 16 : 1;
      if (e.shiftKey && !e.ctrlKey) {
        st.setView({ panX: st.view.panX - (e.deltaX || e.deltaY) * unit });
        return;
      }
      const k = e.ctrlKey ? 0.01 : 0.0015;
      st.setView(zoomAbout(st.view, st.view.zoom * Math.exp(-e.deltaY * unit * k), e.clientX - r.left, e.clientY - r.top));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const maskFor = (l: Layer): AlphaMask | undefined => (l.raster ? peekAlphaMask(l.raster.url) : undefined);

  const vpPoint = (cx: number, cy: number): Pt => {
    const el = vpRef.current;
    if (!el) return { x: cx, y: cy };
    const r = el.getBoundingClientRect();
    return { x: cx - r.left, y: cy - r.top };
  };
  const docAt = (cx: number, cy: number): Pt => {
    const p = vpPoint(cx, cy);
    return screenToDoc(p.x, p.y, useStudio.getState().view);
  };

  const startPan = (cx: number, cy: number) => {
    const v = useStudio.getState().view;
    gestureRef.current = { kind: 'pan', sx: cx, sy: cy, panX: v.panX, panY: v.panY };
  };
  const beginTransform = (g: Gesture) => {
    gestureRef.current = g;
    useStudio.getState().beginGesture();
    setDragging(true);
  };
  const endTransform = () => {
    gestureRef.current = null;
    useStudio.getState().endGesture();
    setDragging(false);
  };
  const pinchGeometry = (): { dist: number; mid: Pt } | null => {
    const pts = [...pointersRef.current.values()];
    if (pts.length < 2) return null;
    const [a, b] = pts;
    const ma = vpPoint(a.x, a.y);
    const mb = vpPoint(b.x, b.y);
    return { dist: Math.hypot(a.x - b.x, a.y - b.y), mid: { x: (ma.x + mb.x) / 2, y: (ma.y + mb.y) / 2 } };
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    const st = useStudio.getState();
    const vp = vpRef.current;
    if (!st.doc || !vp) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    capture(vp, e.pointerId);

    if (pointersRef.current.size >= 2) {
      const cur = gestureRef.current;
      if (cur && (cur.kind === 'move' || cur.kind === 'rotate' || cur.kind === 'scale')) endTransform();
      const geo = pinchGeometry();
      if (geo) gestureRef.current = { kind: 'pinch', ...geo };
      return;
    }
    if (e.button === 1 || (e.button === 0 && isSpaceHeld())) {
      startPan(e.clientX, e.clientY);
      return;
    }
    if (e.button !== 0) return;

    const target = e.target as Element;
    if (target.closest?.('[data-wipe]')) {
      gestureRef.current = { kind: 'wipe' };
      return;
    }
    const sel = st.selectedId ? st.doc.layers.find((l) => l.id === st.selectedId) : undefined;
    const handle = target.closest?.('[data-handle]');
    if (handle && sel && !sel.locked && mode !== 'decompose') {
      const name = handle.getAttribute('data-handle') ?? '';
      const p = docAt(e.clientX, e.clientY);
      if (name === 'rot') {
        const center = gizmoOf(sel.bounds, sel.transform, st.view.zoom).center;
        beginTransform({ kind: 'rotate', id: sel.id, t0: sel.transform, center, a0: angleDeg(p.x - center.x, p.y - center.y) });
        return;
      }
      if (CORNER_NAMES.includes(name)) {
        const corner = name as CornerName;
        beginTransform({
          kind: 'scale', id: sel.id, t0: sel.transform, bounds: sel.bounds, corner,
          anchor: oppositeCornerWorld(sel.bounds, sel.transform, corner),
        });
        return;
      }
    }

    if (st.view.exploded > 0) {
      // 3D planes: DOM hit-testing follows the transforms. Click selects; no drag in the 3D view.
      const id = target.closest?.('[data-layer-id]')?.getAttribute('data-layer-id');
      if (id) {
        st.select(id);
        return;
      }
      st.select(null);
      startPan(e.clientX, e.clientY);
      return;
    }

    if (mode === 'decompose') {
      startPan(e.clientX, e.clientY);
      return;
    }

    const p = docAt(e.clientX, e.clientY);
    const hit = pickLayer(st.doc.layers, p, maskFor);
    if (hit) {
      st.select(hit.id);
      if (!hit.locked) beginTransform({ kind: 'move', id: hit.id, t0: hit.transform, p0: p });
      return;
    }
    st.select(null);
    startPan(e.clientX, e.clientY);
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.buttons === 0) {
      // A release was lost (e.g. outside the window): drop the phantom pointer and finish the gesture.
      pointersRef.current.delete(e.pointerId);
      const stale = gestureRef.current;
      if (stale && (stale.kind === 'move' || stale.kind === 'rotate' || stale.kind === 'scale')) endTransform();
      else if (stale) gestureRef.current = null;
      return;
    }
    const prev = pointersRef.current.get(e.pointerId);
    if (prev) {
      prev.x = e.clientX;
      prev.y = e.clientY;
    }
    const g = gestureRef.current;
    const st = useStudio.getState();
    if (!g || !st.doc) return;
    switch (g.kind) {
      case 'pan':
        st.setView({ panX: g.panX + e.clientX - g.sx, panY: g.panY + e.clientY - g.sy });
        return;
      case 'pinch': {
        const geo = pinchGeometry();
        if (!geo) return;
        const z = zoomAbout(st.view, st.view.zoom * (geo.dist / Math.max(g.dist, 1e-6)), geo.mid.x, geo.mid.y);
        st.setView({
          zoom: z.zoom,
          panX: z.panX + geo.mid.x - g.mid.x,
          panY: z.panY + geo.mid.y - g.mid.y,
        });
        g.dist = geo.dist;
        g.mid = geo.mid;
        return;
      }
      case 'wipe': {
        const p = docAt(e.clientX, e.clientY);
        setSplit(Math.min(1, Math.max(0, p.x / st.doc.width)));
        return;
      }
      case 'move': {
        const p = docAt(e.clientX, e.clientY);
        st.updateLayer(g.id, { transform: moveTransform(g.t0, p.x - g.p0.x, p.y - g.p0.y) }, { history: false });
        return;
      }
      case 'rotate': {
        const p = docAt(e.clientX, e.clientY);
        const t = rotateTransform(g.t0, g.a0, angleDeg(p.x - g.center.x, p.y - g.center.y), e.shiftKey);
        st.updateLayer(g.id, { transform: t }, { history: false });
        return;
      }
      case 'scale': {
        const p = docAt(e.clientX, e.clientY);
        const t = scaleFromCorner({
          bounds: g.bounds, t0: g.t0, corner: g.corner, anchor: g.anchor, pointer: p, keepRatio: e.shiftKey,
        });
        st.updateLayer(g.id, { transform: t }, { history: false });
        return;
      }
    }
  };

  const onPointerEnd = (e: ReactPointerEvent<HTMLDivElement>) => {
    pointersRef.current.delete(e.pointerId);
    const g = gestureRef.current;
    if (!g) return;
    if (g.kind === 'pinch') {
      if (pointersRef.current.size < 2) gestureRef.current = null;
      return;
    }
    if (g.kind === 'move' || g.kind === 'rotate' || g.kind === 'scale') {
      endTransform();
      return;
    }
    gestureRef.current = null;
  };

  const visible = useMemo(() => (doc ? doc.layers.filter((l) => l.visible) : []), [doc]);
  const exploded = view.exploded;
  const docMax = doc ? Math.max(doc.width, doc.height) : 1;
  const isDecompose = mode === 'decompose';
  const selected = doc && selectedId ? doc.layers.find((l) => l.id === selectedId) : undefined;
  const gizmo = selected && !isDecompose && exploded === 0 ? gizmoOf(selected.bounds, selected.transform, view.zoom) : null;
  const cellDoc = Math.max(8, docMax / 48);

  const zoomBy = (factor: number) => {
    const el = vpRef.current;
    if (el) zoomStudioAbout(el.clientWidth / 2, el.clientHeight / 2, factor);
  };
  const fit = () => {
    const el = vpRef.current;
    if (el) useStudio.getState().fitToView(el.clientWidth, el.clientHeight);
  };
  const actualSize = () => {
    const el = vpRef.current;
    if (!el) return;
    const st = useStudio.getState();
    st.setView(zoomAbout(st.view, 1, el.clientWidth / 2, el.clientHeight / 2));
  };

  return (
    <div className="relative h-full w-full">
      <div
        ref={vpRef}
        className="absolute inset-0 overflow-hidden bg-[#0d0d10] select-none"
        style={{ touchAction: 'none' }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
      >
        {doc && (
          <div
            data-stage=""
            className="absolute left-0 top-0"
            style={{
              width: doc.width,
              height: doc.height,
              transform: `translate(${view.panX}px, ${view.panY}px) scale(${view.zoom})`,
              transformOrigin: '0 0',
              perspective: `${docMax * 3}px`,
              perspectiveOrigin: '50% 40%',
              transformStyle: exploded > 0 ? 'preserve-3d' : 'flat',
              // In 3D the stage background would be a flat plane at z = 0 and hide the planes behind it,
              // so the checkerboard is only drawn in the assembled view.
              backgroundImage: exploded > 0 ? undefined : CHECKER,
              backgroundSize: `${cellDoc * 2}px ${cellDoc * 2}px`,
              boxShadow: exploded > 0 ? undefined : '0 0 0 1px rgba(255,255,255,0.06), 0 30px 80px rgba(0,0,0,0.5)',
            }}
          >
            {visible.map((l, i) => (
              <LayerNode
                key={l.id}
                layer={l}
                index={i}
                count={visible.length}
                exploded={exploded}
                docMax={docMax}
                selected={l.id === selectedId}
                dragging={dragging}
              />
            ))}

            {gizmo && selected && (
              <svg
                className="pointer-events-none absolute left-0 top-0"
                width={doc.width}
                height={doc.height}
                style={{ overflow: 'visible' }}
              >
                <polygon
                  points={gizmo.corners.map((c) => `${c.p.x},${c.p.y}`).join(' ')}
                  fill="none"
                  stroke={SELECT_ACCENT}
                  strokeWidth={1.5 / view.zoom}
                />
                <line
                  x1={gizmo.topMid.x} y1={gizmo.topMid.y} x2={gizmo.rotate.x} y2={gizmo.rotate.y}
                  stroke={SELECT_ACCENT}
                  strokeWidth={1.5 / view.zoom}
                />
                {!selected.locked && (
                  <>
                    {gizmo.corners.map((c) => (
                      <circle
                        key={c.name}
                        data-handle={c.name}
                        cx={c.p.x}
                        cy={c.p.y}
                        r={5 / view.zoom}
                        fill="#0d0d10"
                        stroke={SELECT_ACCENT}
                        strokeWidth={1.5 / view.zoom}
                        style={{ pointerEvents: 'auto', cursor: CORNER_CURSOR[c.name] }}
                      />
                    ))}
                    <circle
                      data-handle="rot"
                      cx={gizmo.rotate.x}
                      cy={gizmo.rotate.y}
                      r={6 / view.zoom}
                      fill={SELECT_ACCENT}
                      style={{ pointerEvents: 'auto', cursor: 'grab' }}
                    />
                  </>
                )}
              </svg>
            )}

            {isDecompose && <BoxTool />}

            {doc.source && view.showSource && exploded === 0 && (
              <>
                <div className="pointer-events-none absolute inset-0" style={{ clipPath: `inset(0 ${(1 - split) * 100}% 0 0)` }}>
                  <img src={doc.source.url} alt="" draggable={false} className="block h-full w-full" />
                </div>
                <div
                  data-wipe=""
                  className="absolute top-0"
                  style={{ left: split * doc.width - 6 / view.zoom, width: 12 / view.zoom, height: doc.height, cursor: 'ew-resize' }}
                >
                  <div
                    style={{
                      position: 'absolute', left: '50%', top: 0, bottom: 0, width: 2 / view.zoom,
                      transform: 'translateX(-50%)', background: EXPLODE_ACCENT,
                    }}
                  />
                </div>
              </>
            )}
          </div>
        )}
        {!doc && (
          <div className="pointer-events-none flex h-full items-center justify-center text-sm text-zinc-500">
            No document loaded
          </div>
        )}
      </div>

      {doc && (
        <div className="absolute bottom-3 left-3 z-10 flex items-center gap-1 rounded-md border border-white/10 bg-[#16161b]/90 px-1.5 py-1 text-xs text-zinc-300">
          <button type="button" onClick={() => zoomBy(1 / 1.25)} className="rounded px-2 py-0.5 hover:bg-white/10" aria-label="Zoom out">−</button>
          <span className="w-12 text-center tabular-nums">{Math.round(clampZoom(view.zoom) * 100)}%</span>
          <button type="button" onClick={() => zoomBy(1.25)} className="rounded px-2 py-0.5 hover:bg-white/10" aria-label="Zoom in">+</button>
          <button type="button" onClick={fit} className="rounded px-2 py-0.5 hover:bg-white/10">Fit</button>
          <button type="button" onClick={actualSize} className="rounded px-2 py-0.5 hover:bg-white/10">100%</button>
        </div>
      )}
    </div>
  );
}
