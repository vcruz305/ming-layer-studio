// Export and project actions shared by the Project menu and Ctrl/Cmd+S.
import { downloadBlob, exportFlattenedPng, exportLayerPng, exportOra, exportZip, loadProject, saveProject } from '../export';
import { useStudio } from '../state/store';
import { ACCEPTED_IMAGE_ACCEPT, confirmReplace, openImageFile, pickFile } from './actions';
import { slugify } from './filename';
import { runJob, sleep } from './jobs';
import { useUi } from './ui-store';
import type { SvgExportMode } from '../types';

export type ExportAction =
  | 'open-image'
  | 'open-project'
  | 'save-project'
  | 'svg-hybrid'
  | 'svg-raster'
  | 'svg-vector'
  | 'png-flat'
  | 'png-layers'
  | 'zip'
  | 'ora';

const SVG_ACTIONS: Partial<Record<ExportAction, SvgExportMode>> = {
  'svg-hybrid': 'hybrid',
  'svg-raster': 'raster',
  'svg-vector': 'vector',
};

/** Runs one menu action. Errors are reported through the status-bar job, never thrown. */
export async function runExport(action: ExportAction): Promise<void> {
  const svgMode = SVG_ACTIONS[action];
  if (svgMode) {
    useUi.getState().openDialog('export-svg', svgMode);
    return;
  }

  if (action === 'open-image') {
    const file = await pickFile(ACCEPTED_IMAGE_ACCEPT);
    if (!file) return;
    await runJob('export', 'Opening image', async () => {
      const problem = await openImageFile(file);
      if (problem) throw new Error(problem);
    });
    return;
  }

  if (action === 'open-project') {
    const file = await pickFile('.mlsproj,application/zip');
    if (!file || !confirmReplace()) return;
    const r = await runJob('export', `Opening ${file.name}`, () => loadProject(file));
    if (r.ok) {
      useStudio.getState().loadDoc(r.value);
      useStudio.getState().setMode('edit');
    }
    return;
  }

  const doc = useStudio.getState().doc;
  if (!doc) return;
  const base = slugify(doc.name);

  switch (action) {
    case 'save-project': {
      const r = await runJob('export', 'Saving project', () => saveProject(doc));
      if (r.ok) downloadBlob(r.value, `${base}.mlsproj`);
      return;
    }
    case 'png-flat': {
      const r = await runJob('export', 'Exporting PNG', () => exportFlattenedPng(doc));
      if (r.ok) downloadBlob(r.value, `${base}.png`);
      return;
    }
    case 'zip': {
      const r = await runJob('export', 'Building ZIP bundle', () => exportZip(doc, { svgModes: ['raster', 'hybrid'] }));
      if (r.ok) downloadBlob(r.value, `${base}.zip`);
      return;
    }
    case 'ora': {
      const r = await runJob('export', 'Exporting OpenRaster', () => exportOra(doc));
      if (r.ok) downloadBlob(r.value, `${base}.ora`);
      return;
    }
    case 'png-layers': {
      const layers = doc.layers;
      await runJob('export', `Exporting ${layers.length} layer PNGs`, async (signal, progress) => {
        for (let i = 0; i < layers.length; i++) {
          if (signal.aborted) throw new DOMException('Cancelled', 'AbortError');
          const layer = layers[i];
          const blob = await exportLayerPng(doc, layer.id);
          downloadBlob(blob, `${base}-${String(i + 1).padStart(2, '0')}-${slugify(layer.name)}.png`);
          progress((i + 1) / layers.length);
          // Give the browser time to start each download; many at once get blocked.
          await sleep(250);
        }
      });
      return;
    }
    default:
      return;
  }
}
