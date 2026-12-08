// ZIP bundle: source, RGBA layers, vectors, composite, flattened, SVGs and manifest (owner A5).
import type { StudioDoc, SvgExportMode, Layer } from '../types';
import { exportSvg, validateSvg } from './svg';
import { sanitizeSvgMarkup } from './sanitize';
import { ArchiveBuilder } from './archive';
import { collectSecrets, scrubDocText } from './guard';
import { buildManifest, type LayerFiles } from './manifest';
import { finite, pad, safeFileName, slugify } from './names';
import { asPngBytes, cleanRasterBytes, extForMime, rasterBytes, sniffMime } from './png';
import { renderPngBytes } from './raster';

const ALL_SVG_MODES: SvgExportMode[] = ['raster', 'hybrid', 'vector'];

/** 'vector' is only offered when every visible layer has traced or text data. */
export function defaultSvgModes(doc: StudioDoc): SvgExportMode[] {
  const modes: SvgExportMode[] = ['hybrid', 'raster'];
  const visible = doc.layers.filter((l) => l.visible);
  if (visible.length > 0 && visible.every((l) => !!l.vector || !!l.text)) modes.push('vector');
  return modes;
}

function standaloneVectorSvg(layer: Layer): string {
  const w = finite(layer.bounds.w, 0);
  const h = finite(layer.bounds.h, 0);
  const markup = sanitizeSvgMarkup(layer.vector?.markup ?? '');
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">\n` +
    markup +
    '\n</svg>\n'
  );
}

/**
 * Layout:
 *   source/<original name>, composite.png, flattened.png, export-<mode>.svg, manifest.json,
 *   layers/NN-<slug>.png (original RGBA, NN = back-to-front index + 1), vectors/NN-<slug>.svg.
 */
export async function exportZip(doc: StudioDoc, opts?: { svgModes?: SvgExportMode[] }): Promise<Blob> {
  const secrets = collectSecrets();
  const work = scrubDocText(doc, secrets);
  const modes = opts?.svgModes ?? defaultSvgModes(doc);
  for (const m of modes) if (!ALL_SVG_MODES.includes(m)) throw new Error('Unknown SVG mode: ' + String(m));
  if (new Set(modes).size !== modes.length) throw new Error('Duplicate SVG modes');

  const ar = new ArchiveBuilder();

  if (doc.source && work.source) {
    const bytes = cleanRasterBytes(await rasterBytes(doc.source));
    const fallback = 'source' + extForMime(sniffMime(bytes));
    ar.add('source/' + safeFileName(work.source.name, fallback), bytes, true);
  }

  const width = Math.max(2, String(doc.layers.length).length);
  const layerFiles: LayerFiles[] = [];
  for (let i = 0; i < doc.layers.length; i++) {
    const layer = doc.layers[i];
    const base = pad(i + 1, width) + '-' + slugify(work.layers[i].name);
    const files: LayerFiles = {};
    if (layer.raster) {
      const name = 'layers/' + base + '.png';
      ar.add(name, await asPngBytes(await rasterBytes(layer.raster)), true);
      files.raster = name;
    }
    if (layer.vector) {
      const name = 'vectors/' + base + '.svg';
      ar.addText(name, standaloneVectorSvg(layer));
      files.vector = name;
    }
    layerFiles.push(files);
  }

  if (doc.composite) {
    ar.add('composite.png', await asPngBytes(await rasterBytes(doc.composite)), true);
  }
  ar.add('flattened.png', await renderPngBytes(doc), true);

  for (const mode of modes) {
    const res = await exportSvg(work, mode);
    const check = validateSvg(res.svg, mode);
    if (!check.ok) throw new Error('SVG export (' + mode + ') failed validation: ' + check.problems.join('; '));
    ar.addText('export-' + mode + '.svg', res.svg);
  }

  const manifest = buildManifest(work, layerFiles, new Date());
  ar.addText('manifest.json', JSON.stringify(manifest, null, 2) + '\n');

  const bytes = await ar.build({ strict: true, secrets });
  return new Blob([bytes as BlobPart], { type: 'application/zip' });
}

