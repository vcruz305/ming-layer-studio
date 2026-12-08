// OpenRaster (.ora) export, spec: https://www.openraster.org/ (owner A5).
import type { StudioDoc } from '../types';
import { renderDocToCanvas } from '../canvas/render';
import { ArchiveBuilder } from './archive';
import { collectSecrets, scrubDocText } from './guard';
import { finite, pad, slugify, xmlEscape } from './names';
import { asPngBytes, canvasToPngBytes, rasterBytes } from './png';
import { bakeLayerPng, isPristine, renderPngBytes } from './raster';

const THUMB_MAX = 256;

/**
 * Entry order matters: 'mimetype' must be the first entry, stored, with content image/openraster.
 * stack.xml lists layers TOP-most first (the reverse of the app's back-to-front order).
 * Layer pixels: the original raster when pristine (placed at bounds x/y), otherwise the baked render at doc
 * size with x=y=0. Opacity and visibility are stored as attributes, never baked into pixels.
 */
export async function exportOra(doc: StudioDoc): Promise<Blob> {
  const secrets = collectSecrets();
  const work = scrubDocText(doc, secrets);
  const ar = new ArchiveBuilder();
  ar.add('mimetype', new TextEncoder().encode('image/openraster'), true);

  const width = Math.max(2, String(doc.layers.length).length);
  const stackLayers: string[] = [];

  for (let i = 0; i < doc.layers.length; i++) {
    const layer = doc.layers[i];
    const meta = work.layers[i];
    const file = 'data/' + pad(i + 1, width) + '-' + slugify(meta.name) + '.png';
    let x = 0;
    let y = 0;
    let bytes: Uint8Array;
    if (layer.raster && isPristine(layer)) {
      bytes = await asPngBytes(await rasterBytes(layer.raster));
      x = layer.bounds.x;
      y = layer.bounds.y;
    } else {
      bytes = await bakeLayerPng(doc, i);
    }
    ar.add(file, bytes, true);
    const visibility = layer.visible ? 'visible' : 'hidden';
    stackLayers.push(
      `    <layer name="${xmlEscape(meta.name)}" src="${file}" x="${x}" y="${y}"` +
        ` opacity="${finite(layer.opacity, 1)}" visibility="${visibility}" composite-op="svg:src-over"/>`,
    );
  }

  const stackXml =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    `<image w="${doc.width}" h="${doc.height}" version="0.0.3">\n` +
    '  <stack opacity="1.0" name="root" x="0" y="0">\n' +
    [...stackLayers].reverse().join('\n') +
    (stackLayers.length ? '\n' : '') +
    '  </stack>\n' +
    '</image>\n';
  ar.addText('stack.xml', stackXml);

  ar.add('mergedimage.png', await renderPngBytes(doc), true);

  const scale = Math.min(1, THUMB_MAX / Math.max(1, doc.width), THUMB_MAX / Math.max(1, doc.height));
  const thumbCanvas = await renderDocToCanvas(doc, { background: null, scale });
  ar.add('Thumbnails/thumbnail.png', await canvasToPngBytes(thumbCanvas), true);

  const bytes = await ar.build({ strict: true, secrets });
  return new Blob([bytes as BlobPart], { type: 'image/openraster' });
}
