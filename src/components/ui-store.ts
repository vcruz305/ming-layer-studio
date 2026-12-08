// UI-only state (forms, dialogs, drawers). Editor data lives in useStudio; connection in useConnection.
import { create } from 'zustand';
import type { DecomposeMode, SvgExportMode, Vec2, VectorPreset } from '../types';
import type { AspectId } from './aspect';

export type DialogId = 'connection' | 'demo' | 'about' | 'export-svg';
export type ParamValue = number | string | boolean;

export interface GenerateForm {
  prompt: string;
  aspect: AspectId;
  longEdge: number;
  seed: string;          // empty = random
  steps: number;
  cfg: number;
  transparent: boolean;
}

export interface DecomposeForm {
  numLayers: number;
  prompt: string;
  bucket: 512 | 1024;
  steps: number;
  cfg: number;
  seed: string;
}

export interface VectorizeForm {
  layerId: string | null;
  preset: VectorPreset;
  params: Record<string, ParamValue> | null; // null = preset defaults
}

export interface DecomposeSummary {
  mode: DecomposeMode;
  ms: number;
  workingSize: Vec2;
  requestPrompt: string;
}

export const DEFAULT_GENERATE: GenerateForm = { prompt: '', aspect: '1:1', longEdge: 1024, seed: '', steps: 12, cfg: 1, transparent: false };
export const DEFAULT_DECOMPOSE: DecomposeForm = { numLayers: 5, prompt: '', bucket: 1024, steps: 12, cfg: 2, seed: '' };

interface UiState {
  generate: GenerateForm;
  decompose: DecomposeForm;
  decomposeSub: DecomposeMode;
  editPrompt: string;
  vectorize: VectorizeForm;
  lastDecompose: DecomposeSummary | null;
  dialog: DialogId | null;
  svgMode: SvgExportMode;
  drawers: { tools: boolean; layers: boolean };

  patchGenerate(p: Partial<GenerateForm>): void;
  patchDecompose(p: Partial<DecomposeForm>): void;
  setDecomposeSub(m: DecomposeMode): void;
  setEditPrompt(s: string): void;
  patchVectorize(p: Partial<VectorizeForm>): void;
  setLastDecompose(s: DecomposeSummary | null): void;
  openDialog(d: DialogId, svgMode?: SvgExportMode): void;
  closeDialog(): void;
  toggleDrawer(which: 'tools' | 'layers', open?: boolean): void;
  closeDrawers(): void;
}

export const useUi = create<UiState>()((set, get) => ({
  generate: DEFAULT_GENERATE,
  decompose: DEFAULT_DECOMPOSE,
  decomposeSub: 'auto',
  editPrompt: '',
  vectorize: { layerId: null, preset: 'logo', params: null },
  lastDecompose: null,
  dialog: null,
  svgMode: 'hybrid',
  drawers: { tools: false, layers: false },

  patchGenerate: (p) => set((s) => ({ generate: { ...s.generate, ...p } })),
  patchDecompose: (p) => set((s) => ({ decompose: { ...s.decompose, ...p } })),
  setDecomposeSub: (m) => set({ decomposeSub: m }),
  setEditPrompt: (str) => set({ editPrompt: str }),
  patchVectorize: (p) => set((s) => ({ vectorize: { ...s.vectorize, ...p } })),
  setLastDecompose: (v) => set({ lastDecompose: v }),
  openDialog: (d, svgMode) => set({ dialog: d, svgMode: svgMode ?? get().svgMode }),
  closeDialog: () => set({ dialog: null }),
  toggleDrawer: (which, open) => set((s) => ({ drawers: { ...s.drawers, [which]: open ?? !s.drawers[which] } })),
  closeDrawers: () => set({ drawers: { tools: false, layers: false } }),
}));
