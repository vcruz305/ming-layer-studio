// Centre canvas (owner A3, exploded view E1): checkerboard stage, zoom/pan, select/move/rotate/scale,
// source wipe, exploded 3D view and the Decompose box overlay. DOM/CSS renderer: each layer is a card
// (a box the size of its content) inside one stage whose CSS transform is `translate(pan) scale(zoom)`.
//
// Exploded: the cards sit on a rig that turns in 3D (geometry.ts: explodeRigCss / explodeCardCss).
// The displayed amount eases toward view.exploded in a rAF loop that writes transforms straight to
// the DOM (no React render per frame, no CSS filters). The store's camera (zoom/pan) is written once
// when the ease settles, so the status bar and the pointer maths agree with what is on screen.
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react';
import { useStudio, zoomStudioAbout } from '../state/store';
import type { Layer, Rect, Transform } from '../types';
import { clampZoom, screenToDoc, zoomAbout, type Pt, type ViewMap } from './coords';
import {
  angleDeg, CARD_OUTLINE_PX, CARD_RADIUS_PX, explodeCardCss, explodeCards, explodedBoundsOf, explodedCamera,
  explodeRigCss, gizmoOf, layerCss, moveTransform, oppositeFrameCornerWorld, perspectiveDistance, pickLayer,
  rotateTransform, scaleFromCorner, type AlphaMask, type CornerName, type ExplodeCard,
} from './geometry';
import { loadAlphaMask, peekAlphaMask, peekContentFraction, planeOf } from './images';
import { contentRectFor } from './images';
import { tintedObjectUrl } from './render';
import { BoxTool } from './BoxTool';
import { isSpaceHeld, trackSpaceKey } from './interaction';

type Gesture =
  | { kind: 'pan'; sx: number; sy: number; panX: number; panY: number }
  | { kind: 'move'; id: string; t0: Transform; p0: Pt }
  | { kind: 'rotate'; id: string; t0: Transform; center: Pt; a0: number }
  | { kind: 'scale'; id: string; t0: Transform; bounds: Rect; corner: CornerName; anchor: Pt; frame?: Rect }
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
/** Exploded backdrop: flat dark charcoal (sampled from the reference). */
const EXPLODE_BG = '#1c1d22';
/** Card outline and hover/selection states. Attribute selectors, so the hover never re-renders React. */
const CARD_CSS = `
[data-layer-card] > [data-outline] { border-style: solid; border-color: rgba(255, 255, 255, 0.62); }
[data-layer-card]:hover > [data-outline] { border-style: dashed; border-color: ${EXPLODE_ACCENT}; }
[data-layer-card][data-selected] > [data-outline] { border-style: solid; border-color: ${SELECT_ACCENT}; }
`;
/** Time constant (ms) of the eased exploded amount: the display chases the store value. */
const EXPLODE_TAU_MS = 160;
/** Snap to the target once the remaining distance is below this (keeps the loop finite). */
const EXPLODE_SNAP = 5e-4;

function requestFrame(cb: (t: number) => void): number {
  return typeof requestAnimationFrame === 'function'
    ? requestAnimationFrame(cb)
    : (setTimeout(() => cb(performance.now()), 16) as unknown as number);
}

function cancelFrame(id: number): void {
  if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(id);
  else clearTimeout(id);
}

function capture(el: Element | null, pointerId: number): void {
  try {
    el?.setPointerCapture(pointerId);
  } catch {
    // Synthetic pointer events without an active pointer; gestures still run.
  }
}

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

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

interface CardEls { card: HTMLDivElement; outline: HTMLDivElement }

interface LayerCardProps {
  layer: Layer;
  /** Card box in doc px (the layer's content box, padded). */
  rect: Rect;
  exploded: boolean;
  selected: boolean;
  register: (id: string, els: CardEls | null) => void;
}

/**
 * One layer as a card. The card clips (overflow hidden) to its content box; the layer sits inside at
 * the offset that keeps its pixels where the flat composite puts them. The 3D transform, corner radius
 * and outline are written by the workspace loop, so React only sets the layout.
 */
const LayerCard = memo(function LayerCard({ layer, rect, exploded, selected, register }: LayerCardProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const outlineRef = useRef<HTMLDivElement>(null);
  const id = layer.id;
  useLayoutEffect(() => {
    const card = cardRef.current;
    const outline = outlineRef.current;
    if (card && outline) register(id, { card, outline });
    return () => register(id, null);
  }, [id, register]);
  const b = layer.bounds;
  const style: CSSProperties = {
    position: 'absolute',
    left: rect.x,
    top: rect.y,
    width: rect.w,
    height: rect.h,
    overflow: 'hidden',
    pointerEvents: exploded ? 'auto' : 'none',
    cursor: exploded ? 'pointer' : undefined,
    willChange: exploded ? 'transform' : undefined,
  };
  return (
    <div
      ref={cardRef}
      data-layer-card=""
      data-layer-id={id}
      data-selected={selected ? '' : undefined}
      title={layer.name}
      style={style}
    >
      <div
        style={{
          position: 'absolute',
          left: b.x - rect.x,
          top: b.y - rect.y,
          width: b.w,
          height: b.h,
          transform: layerCss(layer.transform),
          transformOrigin: '50% 50%',
          opacity: layer.opacity,
        }}
      >
        <LayerContent layer={layer} />
      </div>
      <div
        ref={outlineRef}
        data-outline=""
        aria-hidden="true"
        style={{ position: 'absolute', inset: 0, boxSizing: 'border-box', pointerEvents: 'none', borderWidth: 0 }}
      />
    </div>
  );
});

export function Workspace({ showHud = false }: { showHud?: boolean } = {}) {
  const doc = useStudio((s) => s.doc);
  const view = useStudio((s) => s.view);
  const selectedId = useStudio((s) => s.selectedId);
  const mode = useStudio((s) => s.mode);
  const vpRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const rigRef = useRef<HTMLDivElement>(null);
  const gestureRef = useRef<Gesture | null>(null);
  const pointersRef = useRef(new Map<number, Pt>()); // client px
  const [split, setSplit] = useState(0.5);
  const [maskTick, setMaskTick] = useState(0);
  const docId = doc?.id ?? null;
  const target = view.exploded;
  /** Displayed exploded amount (eased). Written by the loop; never triggers a React render. */
  const shownRef = useRef(target);
  /** Camera saved at the first step away from the assembled view; restored when returning to 0. */
  const assembledRef = useRef<ViewMap | null>(null);
  const cardEls = useRef(new Map<string, CardEls>());
  const prevDocId = useRef(docId);

  const registerCard = useCallback((id: string, els: CardEls | null) => {
    if (els) cardEls.current.set(id, els);
    else cardEls.current.delete(id);
  }, []);

  const visible = useMemo(() => (doc ? doc.layers.filter((l) => l.visible) : []), [doc]);
  // Exploded scene: one card per visible layer (back-to-front). Rebuilt when layers or a content box change.
  const scene = useMemo(() => {
    if (!doc) return null;
    const stage = { w: doc.width, h: doc.height };
    const planes = visible.map((l) => planeOf(l));
    const cards: (ExplodeCard & { id: string })[] = explodeCards(planes, stage).map((c, i) => ({ ...c, id: visible[i].id }));
    return { stage, cards };
    // maskTick: a newly known content box changes the card rects.
  }, [doc, visible, maskTick]);
  const sceneRef = useRef(scene);

  /**
   * Writes the exploded pose for amount `k` straight to the DOM: rig rotation, card depth, corner
   * radius and outline. With `moveCamera`, the stage camera eases from the assembled view to the fit
   * of the stack at `k`. Reads refs only, so it can be called from the loop and from layout effects.
   */
  const applyPose = useCallback((k: number, moveCamera: boolean) => {
    const el = vpRef.current;
    const stage = stageRef.current;
    const rig = rigRef.current;
    const sc = sceneRef.current;
    if (!el || !stage || !rig) return;
    const st = useStudio.getState();
    const vpW = el.clientWidth;
    const vpH = el.clientHeight;
    let cam: ViewMap | null = null;
    if (k > 0) {
      if (!assembledRef.current) assembledRef.current = { zoom: st.view.zoom, panX: st.view.panX, panY: st.view.panY };
      const a = assembledRef.current;
      const bb = sc ? explodedBoundsOf(sc.cards, sc.stage, k) : null;
      if (bb && vpW > 0 && vpH > 0) {
        const fit = explodedCamera(bb, vpW, vpH);
        cam = { zoom: lerp(a.zoom, fit.zoom, k), panX: lerp(a.panX, fit.panX, k), panY: lerp(a.panY, fit.panY, k) };
      } else {
        cam = a;
      }
    } else if (assembledRef.current) {
      cam = assembledRef.current;
    }
    if (moveCamera && cam) stage.style.transform = `translate(${cam.panX}px, ${cam.panY}px) scale(${cam.zoom})`;
    const zoom = cam && moveCamera ? cam.zoom : st.view.zoom;
    // The rig is a 3D context only while it is moving: flat at 0 keeps the assembled view a plain 2D composite.
    rig.style.transformStyle = k > 0 ? 'preserve-3d' : 'flat';
    rig.style.transform = explodeRigCss(k);
    const r = k > 0 ? (CARD_RADIUS_PX * k) / zoom : 0;
    const radius = `${r.toFixed(2)}px`;
    const ow = k > 0 ? CARD_OUTLINE_PX / zoom : 0;
    const op = k > 0 ? String(Math.min(1, k).toFixed(3)) : '0';
    if (sc) {
      for (const c of sc.cards) {
        const els = cardEls.current.get(c.id);
        if (!els) continue;
        els.card.style.transform = explodeCardCss(c.depth, k);
        els.card.style.borderRadius = radius;
        els.outline.style.borderRadius = radius;
        els.outline.style.borderWidth = `${ow.toFixed(3)}px`;
        els.outline.style.opacity = op;
      }
    }
  }, []);

  /** Store camera for the settled amount: the fit of the stack (exploded) or the saved assembled view. */
  const settleCamera = useCallback((goal: number) => {
    const st = useStudio.getState();
    const el = vpRef.current;
    const sc = sceneRef.current;
    if (!st.doc || !el) return;
    if (goal > 0) {
      if (!sc || el.clientWidth <= 0 || el.clientHeight <= 0) return;
      const bb = explodedBoundsOf(sc.cards, sc.stage, goal);
      if (!bb) return;
      if (!assembledRef.current) assembledRef.current = { zoom: st.view.zoom, panX: st.view.panX, panY: st.view.panY };
      const c = explodedCamera(bb, el.clientWidth, el.clientHeight);
      st.setView({ zoom: c.zoom, panX: c.panX, panY: c.panY });
    } else if (assembledRef.current) {
      const a = assembledRef.current;
      assembledRef.current = null;
      st.setView({ zoom: a.zoom, panX: a.panX, panY: a.panY });
    }
  }, []);

  useEffect(() => trackSpaceKey(), []);

  // Every commit: keep the cards in the pose of the displayed amount (new layers, selection, resize).
  // The camera is only moved while the amount is easing; a settled view keeps the store camera.
  useLayoutEffect(() => {
    sceneRef.current = scene;
    applyPose(shownRef.current, shownRef.current !== useStudio.getState().view.exploded);
  });

  // A new document starts assembled: snap the displayed amount to 0 and forget the old camera.
  useEffect(() => {
    if (prevDocId.current === docId) return;
    prevDocId.current = docId;
    shownRef.current = 0;
    assembledRef.current = null;
    applyPose(0, false);
  }, [docId, applyPose]);

  // Ease the displayed exploded amount toward the store value (toggle, slider, shortcut alike).
  useEffect(() => {
    let frame = 0;
    let last = 0;
    let alive = true;
    const step = (now: number) => {
      if (!alive) return;
      const goal = useStudio.getState().view.exploded;
      const cur = shownRef.current;
      const dt = last === 0 ? 16 : Math.min(64, Math.max(0, now - last));
      last = now;
      let next = cur + (goal - cur) * (1 - Math.exp(-dt / EXPLODE_TAU_MS));
      if (Math.abs(goal - next) < EXPLODE_SNAP) next = goal;
      shownRef.current = next;
      applyPose(next, true);
      if (next !== goal) frame = requestFrame(step);
      else settleCamera(goal);
    };
    frame = requestFrame(step);
    return () => {
      alive = false;
      cancelFrame(frame);
    };
  }, [target, docId, applyPose, settleCamera]);

  // Fit a newly loaded doc to the viewport (skipped while the viewport has no layout size).
  useEffect(() => {
    const el = vpRef.current;
    if (!el) return;
    if (docId && el.clientWidth > 0 && el.clientHeight > 0) useStudio.getState().fitToView(el.clientWidth, el.clientHeight);
  }, [docId]);

  // Track the viewport size: refit a settled exploded stack on resize, and record the size before any doc exists.
  useEffect(() => {
    const el = vpRef.current;
    if (!el) return;
    const sync = () => {
      const st = useStudio.getState();
      if (!st.doc) st.fitToView(el.clientWidth, el.clientHeight);
      else if (shownRef.current > 0 && shownRef.current === st.view.exploded) settleCamera(shownRef.current);
      else applyPose(shownRef.current, true);
    };
    sync();
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(sync);
    ro?.observe(el);
    return () => ro?.disconnect();
  }, [applyPose, settleCamera]);

  // Alpha masks for pixel-accurate picking and content boxes; re-render once they arrive.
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

  // A content box that just arrived changes the stack's fit: refit a settled exploded view.
  useEffect(() => {
    if (maskTick === 0) return;
    const st = useStudio.getState();
    if (shownRef.current > 0 && shownRef.current === st.view.exploded) settleCamera(shownRef.current);
  }, [maskTick, settleCamera]);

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
  };
  const endTransform = () => {
    gestureRef.current = null;
    useStudio.getState().endGesture();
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
        // The resize anchors on the frame's opposite corner so a content-corner drag scales the
        // content in place; frame is captured at gesture start and reused by the move handler.
        const frame = sel.raster?.url
          ? contentRectFor(sel.bounds, peekContentFraction(sel.raster.url)) ?? sel.bounds
          : sel.bounds;
        beginTransform({
          kind: 'scale', id: sel.id, t0: sel.transform, bounds: sel.bounds, corner, frame,
          anchor: oppositeFrameCornerWorld(sel.bounds, sel.transform, frame, corner),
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
          frame: g.frame,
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

  const explodedMode = target > 0;
  const docMax = doc ? Math.max(doc.width, doc.height) : 1;
  const isDecompose = mode === 'decompose';
  const hasLayers = !!doc && doc.layers.length > 0;
  const hasVisibleLayers = !!doc && doc.layers.some((l) => l.visible);
  // The source backdrop must never duplicate the exploded cards: with any layers in the doc it is
  // only drawn in the flat view, and only while nothing is visible (source-only docs and the
  // pre-decompose box workflow). Exploded mode draws the layers, not a flat copy of the picture.
  const showBackdrop = !!doc?.source && (explodedMode ? !hasLayers : !hasVisibleLayers);
  const selected = doc && selectedId ? doc.layers.find((l) => l.id === selectedId) : undefined;
  // Selection frame hugs the visible content, not the full layer bounds (Ming layers carry low-alpha
  // residue across the whole canvas, so the bounds are much larger than the content). Fallback: bounds.
  const frameRect = selected && selected.raster?.url
    ? contentRectFor(selected.bounds, peekContentFraction(selected.raster.url)) ?? selected.bounds
    : selected?.bounds;
  const gizmo = selected && !isDecompose && !explodedMode && frameRect
    ? gizmoOf(selected.bounds, selected.transform, view.zoom, frameRect)
    : null;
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

  const stageStyle = {
    width: doc?.width ?? 0,
    height: doc?.height ?? 0,
    transform: `translate(${view.panX}px, ${view.panY}px) scale(${view.zoom})`,
    transformOrigin: '0 0',
    // Perspective on the stage projects the rig's 3D children; no effect while the rig is flat.
    perspective: `${perspectiveDistance(docMax)}px`,
    perspectiveOrigin: '50% 50%',
    // In 3D the stage background would be a flat plane at z = 0 and hide the cards behind it,
    // so the checkerboard is only drawn in the assembled view.
    backgroundImage: explodedMode ? undefined : CHECKER,
    backgroundSize: `${cellDoc * 2}px ${cellDoc * 2}px`,
    boxShadow: explodedMode ? undefined : '0 0 0 1px rgba(255,255,255,0.06), 0 30px 80px rgba(0,0,0,0.5)',
  } as CSSProperties;

  const viewportStyle: CSSProperties = {
    touchAction: 'none',
    background: explodedMode ? EXPLODE_BG : undefined,
  };

  return (
    <div className="relative h-full w-full">
      <style>{CARD_CSS}</style>
      <div
        ref={vpRef}
        className="absolute inset-0 overflow-hidden bg-[#0d0d10] select-none"
        style={viewportStyle}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
      >
        {doc && (
          <div ref={stageRef} data-stage="" className="absolute left-0 top-0" style={stageStyle}>
            {showBackdrop && doc.source && (
              <img
                data-source-backdrop=""
                src={doc.source.url}
                alt=""
                draggable={false}
                className="pointer-events-none absolute inset-0 block h-full w-full"
              />
            )}

            <div
              ref={rigRef}
              data-rig=""
              className="absolute left-0 top-0"
              style={{ width: doc.width, height: doc.height, transformOrigin: '50% 50%' }}
            >
              {visible.map((l, i) => (
                <LayerCard
                  key={l.id}
                  layer={l}
                  rect={scene?.cards[i]?.rect ?? { x: l.bounds.x, y: l.bounds.y, w: l.bounds.w, h: l.bounds.h }}
                  exploded={explodedMode}
                  selected={l.id === selectedId}
                  register={registerCard}
                />
              ))}
            </div>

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

            {doc.source && view.showSource && !explodedMode && hasLayers && (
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

      {doc && doc.source && showBackdrop && (
        <div
          data-source-chip=""
          className="pointer-events-none absolute left-3 top-3 z-10 flex items-center gap-1.5 rounded-md border border-white/10 bg-[#16161b]/90 px-2 py-1 text-xs text-zinc-300"
        >
          <span className="h-1.5 w-1.5 rounded-full bg-zinc-400" aria-hidden="true" />
          Source image · not a layer
        </div>
      )}

      {showHud && doc && (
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
