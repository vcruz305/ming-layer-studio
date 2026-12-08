// Screen <-> document mapping (owner A3).
// Contract: screen px = doc px * zoom + pan, where pan is measured from the viewport's top-left.
// "Letterboxing": a doc smaller/larger than the viewport is contain-fitted and centred; the
// leftover bands are part of pan, so every mapping below is the same affine transform.

export const ZOOM_MIN = 0.01;
export const ZOOM_MAX = 32;

export interface Pt { x: number; y: number }
export interface ViewMap { zoom: number; panX: number; panY: number }
export interface ClientRect { left: number; top: number; width: number; height: number }

export interface Letterbox { scale: number; x: number; y: number; width: number; height: number }

export function clampZoom(z: number): number {
  if (!Number.isFinite(z)) return 1;
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z));
}

/** Contain-fit a srcW×srcH box inside a vpW×vpH viewport, centred (letterboxed). */
export function letterbox(srcW: number, srcH: number, vpW: number, vpH: number): Letterbox {
  if (!(srcW > 0 && srcH > 0 && vpW > 0 && vpH > 0)) return { scale: 1, x: 0, y: 0, width: 0, height: 0 };
  const scale = Math.min(vpW / srcW, vpH / srcH);
  const width = srcW * scale;
  const height = srcH * scale;
  return { scale, x: (vpW - width) / 2, y: (vpH - height) / 2, width, height };
}

/** View that shows the whole doc inside the viewport (zoom clamped to the allowed range). */
export function fitView(docW: number, docH: number, vpW: number, vpH: number, padding = 32): ViewMap {
  if (!(docW > 0 && docH > 0)) return { zoom: 1, panX: 0, panY: 0 };
  const aw = Math.max(1, vpW - 2 * padding);
  const ah = Math.max(1, vpH - 2 * padding);
  const zoom = clampZoom(Math.min(aw / docW, ah / docH));
  return { zoom, panX: (vpW - docW * zoom) / 2, panY: (vpH - docH * zoom) / 2 };
}

/** Viewport px → doc px. */
export function screenToDoc(sx: number, sy: number, v: ViewMap): Pt {
  return { x: (sx - v.panX) / v.zoom, y: (sy - v.panY) / v.zoom };
}

/** Doc px → viewport px. */
export function docToScreen(x: number, y: number, v: ViewMap): Pt {
  return { x: x * v.zoom + v.panX, y: y * v.zoom + v.panY };
}

/**
 * Client (page) px → doc px, using the on-screen rect of an element whose box is exactly the doc
 * (e.g. the stage). Uses the rendered rect, so CSS transforms and letterboxing are already applied.
 */
export function clientToDoc(clientX: number, clientY: number, rect: ClientRect, docW: number, docH: number): Pt {
  if (!(rect.width > 0 && rect.height > 0)) return { x: 0, y: 0 };
  return {
    x: ((clientX - rect.left) * docW) / rect.width,
    y: ((clientY - rect.top) * docH) / rect.height,
  };
}

/** New view with the given zoom, keeping the doc point under viewport (sx, sy) fixed. */
export function zoomAbout(v: ViewMap, newZoom: number, sx: number, sy: number): ViewMap {
  const zoom = clampZoom(newZoom);
  const d = screenToDoc(sx, sy, v);
  return { zoom, panX: sx - d.x * zoom, panY: sy - d.y * zoom };
}

export function isInsideDoc(p: Pt, docW: number, docH: number): boolean {
  return p.x >= 0 && p.y >= 0 && p.x <= docW && p.y <= docH;
}
