// Byte-level helpers: blob bytes, MIME sniffing, PNG metadata stripping, canvas -> PNG (owner A5).

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** Chunks that can carry free text (and therefore URLs/keys if a source tool wrote them). */
const METADATA_CHUNKS = new Set(['tEXt', 'zTXt', 'iTXt', 'eXIf']);

export function isPng(b: Uint8Array): boolean {
  return b.length >= 8 && PNG_SIGNATURE.every((v, i) => b[i] === v);
}

export function sniffMime(b: Uint8Array): 'image/png' | 'image/jpeg' | 'image/webp' | null {
  if (isPng(b)) return 'image/png';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (
    b.length >= 12 &&
    b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && // RIFF
    b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50 // WEBP
  ) return 'image/webp';
  return null;
}

export function extForMime(mime: string | null): string {
  switch (mime) {
    case 'image/png': return '.png';
    case 'image/jpeg': return '.jpg';
    case 'image/webp': return '.webp';
    default: return '.bin';
  }
}

export async function blobBytes(blob: Blob): Promise<Uint8Array> {
  const buf = typeof blob.arrayBuffer === 'function'
    ? await blob.arrayBuffer()
    : await new Response(blob).arrayBuffer();
  return new Uint8Array(buf);
}

/**
 * Removes tEXt/zTXt/iTXt/eXIf chunks and any bytes after IEND. Pixel data and
 * all other chunks are copied byte-for-byte. Non-PNG input is returned unchanged.
 */
export function stripPngMetadata(bytes: Uint8Array): Uint8Array {
  if (!isPng(bytes)) return bytes;
  const parts: Uint8Array[] = [bytes.subarray(0, 8)];
  let total = 8;
  let p = 8;
  let sawEnd = false;
  while (p < bytes.length && !sawEnd) {
    if (p + 12 > bytes.length) throw new Error('Malformed PNG: truncated chunk header');
    const len = bytes[p] * 0x1000000 + (bytes[p + 1] << 16) + (bytes[p + 2] << 8) + bytes[p + 3];
    const type = String.fromCharCode(bytes[p + 4], bytes[p + 5], bytes[p + 6], bytes[p + 7]);
    const end = p + 12 + len;
    if (end > bytes.length) throw new Error('Malformed PNG: chunk "' + type + '" overruns file');
    if (!METADATA_CHUNKS.has(type)) {
      parts.push(bytes.subarray(p, end));
      total += end - p;
    }
    p = end;
    if (type === 'IEND') sawEnd = true;
  }
  if (!sawEnd) throw new Error('Malformed PNG: missing IEND');
  const out = new Uint8Array(total);
  let o = 0;
  for (const part of parts) {
    out.set(part, o);
    o += part.length;
  }
  return out;
}

/** Clean bytes for storage: strips PNG text chunks, leaves other formats untouched. */
export function cleanRasterBytes(bytes: Uint8Array): Uint8Array {
  return stripPngMetadata(bytes);
}

export function blobOf(bytes: Uint8Array, type: string): Blob {
  return new Blob([bytes as BlobPart], { type });
}

export function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG encoding failed'))), 'image/png');
  });
}

export async function canvasToPngBytes(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  return stripPngMetadata(await blobBytes(await canvasToPngBlob(canvas)));
}

/** Raw bytes of a layer/source raster: the in-memory blob, or a fetch of its URL (demo assets). */
export async function rasterBytes(r: { blob?: Blob; url?: string }): Promise<Uint8Array> {
  if (r.blob) return blobBytes(r.blob);
  if (r.url) {
    const res = await fetch(r.url);
    if (!res.ok) throw new Error('Could not read raster (HTTP ' + res.status + ')');
    return new Uint8Array(await res.arrayBuffer());
  }
  throw new Error('Layer raster has no data');
}

/** Ensures PNG bytes: PNG input is metadata-stripped, anything else is decoded and re-encoded. */
export async function asPngBytes(bytes: Uint8Array): Promise<Uint8Array> {
  if (isPng(bytes)) return stripPngMetadata(bytes);
  const mime = sniffMime(bytes);
  if (!mime) throw new Error('Unsupported raster format');
  const bitmap = await createImageBitmap(blobOf(bytes, mime));
  try {
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    ctx.drawImage(bitmap, 0, 0);
    return await canvasToPngBytes(canvas);
  } finally {
    bitmap.close();
  }
}
