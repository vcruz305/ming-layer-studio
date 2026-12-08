// Ming Layer Studio — editor store contract v1 (owner A0 defines; A3 implements in src/state/store.ts).
// Other workers import `useStudio` from './store' and use ONLY these fields/actions.
import type { StudioDoc, Layer, EndpointConfig, ConnTest, Rect } from '../types';

export type Mode = 'generate' | 'decompose' | 'edit' | 'vectorize';

export interface ViewState {
  zoom: number; panX: number; panY: number;  // screen px = doc px * zoom + pan
  exploded: number;                          // 0 = assembled, 1 = fully exploded 3D view
  showSource: boolean;                       // compare overlay / side-by-side with original
}

/** A box drawn by the user, in DOC px (converted to 0..999 only when sending to the provider). */
export interface DraftBox { id: string; name: string; rect: Rect; order: number }

export interface Job { id: string; kind: 'generate' | 'decompose' | 'vectorize' | 'export'; label: string; startedAt: number; progress?: number; error?: string; done?: boolean; ms?: number }

export interface StudioState {
  doc: StudioDoc | null;
  selectedId: string | null;
  mode: Mode;
  view: ViewState;
  boxes: DraftBox[];
  jobs: Job[];

  loadDoc(doc: StudioDoc): void;              // replaces doc, clears history
  setMode(m: Mode): void;
  select(id: string | null): void;
  updateLayer(id: string, patch: Partial<Layer>, opts?: { history?: boolean }): void; // history default true
  addLayers(layers: Layer[], opts?: { at?: number }): void;
  removeLayer(id: string): void;
  duplicateLayer(id: string): void;
  reorderLayer(fromIndex: number, toIndex: number): void;
  resetTransform(id: string): void;
  undo(): void; redo(): void; canUndo(): boolean; canRedo(): boolean;
  beginGesture(): void; endGesture(): void;   // coalesce drag edits into one undo step
  setView(patch: Partial<ViewState>): void;
  fitToView(viewportW: number, viewportH: number): void;
  setBoxes(boxes: DraftBox[]): void;
  startJob(j: Omit<Job, 'startedAt'>): void; finishJob(id: string, patch: Partial<Job>): void;
}

/** Connection store (owner A1, src/state/connection.ts). API keys live in memory only;
 *  baseUrl/protocol/model/timeout persist to localStorage ONLY when persist === true. */
export interface ConnectionState {
  design: EndpointConfig; layer: EndpointConfig; shared: boolean; persist: boolean;
  lastTest: { design?: ConnTest; layer?: ConnTest };
  setEndpoint(which: 'design' | 'layer', patch: Partial<EndpointConfig>): void;
  setShared(v: boolean): void; setPersist(v: boolean): void;
  test(which: 'design' | 'layer'): Promise<ConnTest>;   // user-initiated only
}
