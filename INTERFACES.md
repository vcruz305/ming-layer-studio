# Cross-module interfaces (contract v1, owner A0)

All types are from `src/types.ts`; store and connection contracts are in `src/state/contract.ts`. Implement exactly these exports so modules integrate without edits. You may add more exports, but you must not change these.

## A1: `src/providers/index.ts`
```ts
export function createProvider(cfg: EndpointConfig): Provider;   // picks the adapter by cfg.protocol
export function classifyFetchError(err: unknown, url: string): ConnTest; // CORS / LNA / mixed-content / timeout heuristics
export function toNormalizedBox(rect: Rect, docW: number, docH: number): [number, number, number, number]; // doc px → 0..999 xyxy ints, clamped
export function buildBBoxPrompt(targets: BBoxTarget[]): string;   // the documented Ming Layer 0.2 bbox prompt
```
`src/state/connection.ts`: `export const useConnection` (a zustand hook implementing `ConnectionState`).

## A3: canvas and state
- `src/state/store.ts`: `export const useStudio` (a zustand hook implementing `StudioState`).
- `src/state/importers.ts`:
  ```ts
  export async function docFromImage(blob: Blob, name: string): Promise<StudioDoc>;            // source only, no layers yet
  export async function layersFromDecompose(r: DecomposeResult, doc: StudioDoc, meta: DecompositionMeta): Promise<{ layers: Layer[]; composite?: RasterData }>; // scales working size → doc px
  export async function docFromDemo(m: DemoManifest, baseUrl: string): Promise<StudioDoc>;     // baseUrl = import.meta.env.BASE_URL + 'demos/<id>/'
  export function newLayerId(name: string, existing: string[]): string;
  ```
- `src/canvas/Workspace.tsx`: `export function Workspace(): JSX.Element`. This is the centre canvas: checkerboard, zoom/pan, select/move/rotate/scale handles, the exploded 3D view driven by `view.exploded`, and the source compare driven by `view.showSource`.
- `src/canvas/BoxTool.tsx`: `export function BoxTool(): JSX.Element`. An overlay used in Decompose mode. It draws, moves, resizes and deletes boxes in doc px and writes them with `setBoxes`.
- `src/canvas/render.ts`:
  ```ts
  export async function renderDocToCanvas(doc: StudioDoc, opts?: { scale?: number; only?: string[]; background?: string | null }): Promise<HTMLCanvasElement>; // honours order, visibility, transform, opacity, tint, mode (vector/text drawn too)
  export async function applyTint(src: CanvasImageSource, w: number, h: number, color: string): Promise<HTMLCanvasElement>;
  ```

## A4: vectorization and SVG
- `src/vectorization/index.ts`:
  ```ts
  export const PRESETS: Record<VectorPreset, { label: string; description: string; params: Record<string, number | string | boolean> }>;
  export async function vectorizeLayer(layer: Layer, preset: VectorPreset, params?: Record<string, number | string | boolean>, signal?: AbortSignal): Promise<VectorData>; // runs in a Web Worker
  ```
- `src/export/svg.ts`:
  ```ts
  export async function exportSvg(doc: StudioDoc, mode: SvgExportMode, opts?: { includeHidden?: boolean }): Promise<SvgExportResult>;
  export function validateSvg(svg: string, mode: SvgExportMode): { ok: boolean; problems: string[] }; // full-vector: no <image>, no data: payloads; all modes: no script/on*/external refs
  ```
- `src/export/sanitize.ts`: `export function sanitizeSvgMarkup(markup: string): string;` (allow-list based).

## A5: export and persistence
- `src/export/index.ts`:
  ```ts
  export function downloadBlob(blob: Blob, filename: string): void;
  export async function exportFlattenedPng(doc: StudioDoc): Promise<Blob>;
  export async function exportLayerPng(doc: StudioDoc, layerId: string): Promise<Blob>;
  export async function exportZip(doc: StudioDoc, opts?: { svgModes?: SvgExportMode[] }): Promise<Blob>; // source, RGBA layers, vector layers, composite, SVGs, manifest.json (models/params/seed) — never endpoints/keys
  export async function exportOra(doc: StudioDoc): Promise<Blob>;
  export async function saveProject(doc: StudioDoc): Promise<Blob>;   // .mlsproj (zip)
  export async function loadProject(file: Blob): Promise<StudioDoc>;
  ```

## A2: UI
`src/App.tsx` owns the layout and wires everything above. `src/demo/` holds the demo picker (reads `public/demos/index.json`).

## Bridge HTTP API (A1, documented in `docs/api.md`)
The bridge is compatible with the vLLM-Omni Ming chat-completions protocol, so a single `vllm-omni` adapter works with both. It also offers `/v1/images/generations` for Ming Design.
