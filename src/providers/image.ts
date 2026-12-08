// Image helpers: data-URL <-> Blob, base64, PNG/JPEG header sniffing (no decode, works in Node and browsers).
import { ProviderError } from './errors';

export interface ParsedImage {
  blob: Blob;
  width: number;
  height: number;
  mime: 'image/png' | 'image/jpeg';
}

export function sniffImage(bytes: Uint8Array): { mime: 'image/png' | 'image/jpeg'; width: number; height: number } | null {
  if (bytes.length >= 24 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return { mime: 'image/png', width: dv.getUint32(16), height: dv.getUint32(20) };
  }
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let i = 2;
    while (i + 9 <= bytes.length) {
      if (bytes[i] !== 0xff) return null;
      const marker = bytes[i + 1];
      if (marker === 0xff) {
        i += 1;
        continue;
      }
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        i += 2;
        continue;
      }
      const sof = [0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker);
      if (sof) {
        return { mime: 'image/jpeg', height: dv.getUint16(i + 5), width: dv.getUint16(i + 7) };
      }
      i += 2 + dv.getUint16(i + 2);
    }
  }
  return null;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let s = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    s += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(s);
}

export function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Decode a `data:image/png|jpeg;base64,...` URL returned by an endpoint. Remote URLs are refused. */
export function dataUrlToImage(url: string): ParsedImage {
  const m = /^data:(image\/(?:png|jpeg));base64,([A-Za-z0-9+/=\s]+)$/.exec(url);
  if (!m) throw new ProviderError('bad-response', 'The endpoint returned an image that is not a base64 PNG/JPEG data URL.');
  const bytes = base64ToBytes(m[2].replace(/\s+/g, ''));
  const info = sniffImage(bytes);
  if (!info) throw new ProviderError('bad-response', 'The endpoint returned bytes that are not a valid PNG or JPEG.');
  return { blob: new Blob([bytes], { type: info.mime }), width: info.width, height: info.height, mime: info.mime };
}

/** Blob -> `data:` URL for request bodies (PNG if the type is unknown). */
export async function blobToDataUrl(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const mime = blob.type === 'image/jpeg' ? 'image/jpeg' : 'image/png';
  return `data:${mime};base64,${bytesToBase64(bytes)}`;
}

/** Read width/height from a Blob's header without decoding it. */
export async function blobDimensions(blob: Blob): Promise<{ width: number; height: number } | null> {
  const bytes = new Uint8Array(await blob.slice(0, 64 * 1024).arrayBuffer());
  const info = sniffImage(bytes);
  return info ? { width: info.width, height: info.height } : null;
}
