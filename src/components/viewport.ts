// Viewport helpers shared by the status bar and keyboard shortcuts. The canvas wrapper is #canvas-viewport (see App.tsx).
import { useStudio } from '../state/store';

export const VIEWPORT_ID = 'canvas-viewport';
const MIN_ZOOM = 0.05;
const MAX_ZOOM = 8;

export function viewportSize(): { w: number; h: number } | null {
  const el = document.getElementById(VIEWPORT_ID);
  if (!el || el.clientWidth === 0 || el.clientHeight === 0) return null;
  return { w: el.clientWidth, h: el.clientHeight };
}

export function fitActiveViewport(): void {
  const v = viewportSize();
  if (v) useStudio.getState().fitToView(v.w, v.h);
}

/** Zoom by `factor` keeping the viewport centre fixed (screen px = doc px * zoom + pan). */
export function zoomBy(factor: number): void {
  const st = useStudio.getState();
  const { zoom, panX, panY } = st.view;
  const nextZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom * factor));
  const k = nextZoom / zoom;
  const v = viewportSize();
  const cx = v ? v.w / 2 : 0;
  const cy = v ? v.h / 2 : 0;
  st.setView({ zoom: nextZoom, panX: cx - (cx - panX) * k, panY: cy - (cy - panY) * k });
}
