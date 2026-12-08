// Cross-panel actions: file picking, image import, layer factories, confirmations.
import { IDENTITY, type ImageResult, type Layer, type LayerProvenance, type StudioDoc, type TextData } from '../types';
import { docFromImage, newLayerId } from '../state/importers';
import { useStudio } from '../state/store';
import { SYSTEM_FONT_FAMILIES } from './fonts';

export const ACCEPTED_IMAGE_TYPES: readonly string[] = ['image/png', 'image/jpeg', 'image/webp'];
export const ACCEPTED_IMAGE_ACCEPT = 'image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp';
export const MAX_IMAGE_BYTES = 25 * 1024 * 1024;

export function validateImageFile(file: { type: string; size: number }): string | null {
  if (!ACCEPTED_IMAGE_TYPES.includes(file.type)) return 'Please choose a PNG, JPG or WebP image.';
  if (file.size > MAX_IMAGE_BYTES) return 'Images must be 25 MB or smaller.';
  return null;
}

export function hasLayers(): boolean {
  return (useStudio.getState().doc?.layers.length ?? 0) > 0;
}

/** Replacing a project that has layers discards them, so ask first. */
export function confirmReplace(): boolean {
  if (!hasLayers()) return true;
  return window.confirm('Replace the current project? Layers that you have not saved will be lost.');
}

/** Opens the native file picker. Resolves null when nothing is chosen (or the picker is dismissed). */
export function pickFile(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.click();
  });
}

/** Loads an image as a source-only project and switches to Decompose. Returns an error message or null. */
export async function openImageFile(file: File): Promise<string | null> {
  const problem = validateImageFile(file);
  if (problem) return problem;
  if (!confirmReplace()) return null;
  try {
    const doc = await docFromImage(file, file.name);
    useStudio.getState().loadDoc(doc);
    useStudio.getState().setMode('decompose');
    return null;
  } catch {
    return 'Could not read this image. Try a different PNG, JPG or WebP file.';
  }
}

/** The original source pixels as a Blob (runtime blob, or fetched from the bundled URL). */
export async function getSourceBlob(doc: StudioDoc): Promise<Blob> {
  if (!doc.source) throw new Error('This project has no source image.');
  if (doc.source.blob) return doc.source.blob;
  const res = await fetch(doc.source.url);
  if (!res.ok) throw new Error(`Could not read the source image (HTTP ${res.status}).`);
  return res.blob();
}

export function nextTextLayer(doc: StudioDoc): Layer {
  const ids = doc.layers.map((l) => l.id);
  const n = doc.layers.filter((l) => l.kind === 'text').length + 1;
  const name = `Text ${n}`;
  const fontSize = Math.max(24, Math.round(doc.height * 0.08));
  const text: TextData = {
    text: 'Your text',
    fontFamily: SYSTEM_FONT_FAMILIES[0].value,
    fontSize,
    fontWeight: 700,
    color: '#ffffff',
    align: 'center',
    letterSpacing: 0,
  };
  return {
    id: newLayerId(name, ids),
    name,
    kind: 'text',
    visible: true,
    locked: false,
    opacity: 1,
    bounds: { x: Math.round(doc.width * 0.2), y: Math.round(doc.height * 0.4), w: Math.round(doc.width * 0.6), h: Math.round(fontSize * 1.4) },
    transform: { ...IDENTITY },
    mode: 'text',
    text,
  };
}

/** A whole-image AI edit as a new top layer (the originals stay underneath and can be hidden). */
export function aiEditLayer(doc: StudioDoc, img: ImageResult, provenance: LayerProvenance): Layer {
  const name = 'AI edit';
  return {
    id: newLayerId(name, doc.layers.map((l) => l.id)),
    name,
    kind: 'generated',
    visible: true,
    locked: false,
    opacity: 1,
    bounds: { x: 0, y: 0, w: doc.width, h: doc.height },
    transform: { ...IDENTITY },
    mode: 'raster',
    raster: { url: URL.createObjectURL(img.image), blob: img.image, width: img.width, height: img.height },
    provenance,
  };
}
