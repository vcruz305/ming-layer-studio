// Test-only fixtures for the export/persistence suites (owner A5). Not imported by app code.
import { zlibSync } from 'fflate';
import type { Layer, StudioDoc } from '../../types';
import { IDENTITY } from '../../types';

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

/** A structurally valid PNG (w x h transparent RGBA) with optional extra chunks inserted before IDAT. */
export function makePng(w: number, h: number, extra: { type: string; data: Uint8Array }[] = []): Uint8Array {
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, w);
  dv.setUint32(4, h);
  ihdr[8] = 8; ihdr[9] = 6; // 8-bit RGBA
  const raw = new Uint8Array(h * (1 + w * 4)); // filter byte 0 per row, all zero pixels
  const parts = [
    chunk('IHDR', ihdr),
    ...extra.map((e) => chunk(e.type, e.data)),
    chunk('IDAT', zlibSync(raw)),
    chunk('IEND', new Uint8Array(0)),
  ];
  const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const total = sig.length + parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  out.set(sig, 0);
  let o = sig.length;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

export function tEXt(keyword: string, text: string): { type: string; data: Uint8Array } {
  const enc = new TextEncoder().encode(keyword + '\0' + text);
  return { type: 'tEXt', data: enc };
}

export function makeLayer(id: string, name: string, over: Partial<Layer> = {}): Layer {
  return {
    id,
    name,
    kind: 'ming-layer',
    visible: true,
    locked: false,
    opacity: 1,
    bounds: { x: 0, y: 0, w: 4, h: 4 },
    transform: { ...IDENTITY },
    mode: 'raster',
    raster: { url: 'blob:fake/' + id, blob: new Blob([makePng(4, 4) as BlobPart], { type: 'image/png' }), width: 4, height: 4 },
    ...over,
  };
}

export function makeDoc(over: Partial<StudioDoc> = {}): StudioDoc {
  return {
    id: 'doc-1',
    name: 'Test doc',
    width: 8,
    height: 8,
    source: { url: 'blob:fake/source', blob: new Blob([makePng(8, 8) as BlobPart], { type: 'image/png' }), width: 8, height: 8, name: 'photo.png' },
    layers: [makeLayer('bg', 'Background'), makeLayer('hair-1', 'Hair highlight')],
    meta: { createdAt: '2026-12-01T00:00:00.000Z' },
    ...over,
  };
}

/** Stand-in for the canvas returned by renderDocToCanvas: encodes to a valid PNG at the requested size. */
export function fakeCanvas(doc: StudioDoc, opts?: { scale?: number }): HTMLCanvasElement {
  const s = opts?.scale ?? 1;
  const w = Math.max(1, Math.round(doc.width * s));
  const h = Math.max(1, Math.round(doc.height * s));
  const bytes = makePng(w, h);
  return {
    width: w,
    height: h,
    toBlob(cb: (b: Blob | null) => void, type?: string) {
      cb(new Blob([bytes as BlobPart], { type: type ?? 'image/png' }));
    },
  } as unknown as HTMLCanvasElement;
}

export async function readAll(blob: Blob): Promise<Uint8Array> {
  return new Uint8Array(await blob.arrayBuffer());
}
