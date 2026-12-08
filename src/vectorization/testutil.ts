// Test helpers for A4 (no runtime imports; used only by *.test.ts).
import { inflateSync } from 'node:zlib';

/** Encode straight RGBA8 pixels as a valid PNG (stored deflate blocks; no compression library needed). */
export function encodePng(w: number, h: number, rgba: Uint8Array): Uint8Array {
  if (rgba.length !== w * h * 4) throw new Error('rgba size mismatch');
  const stride = w * 4 + 1;
  const raw = new Uint8Array(h * stride);
  for (let y = 0; y < h; y++) {
    raw[y * stride] = 0; // filter: none
    raw.set(rgba.subarray(y * w * 4, (y + 1) * w * 4), y * stride + 1);
  }
  // zlib stream: header, stored blocks (<= 65535 bytes each), Adler-32.
  const blocks: Uint8Array[] = [new Uint8Array([0x78, 0x01])];
  for (let off = 0; off < raw.length || off === 0; off += 65535) {
    const len = Math.min(65535, raw.length - off);
    const last = off + len >= raw.length ? 1 : 0;
    const hdr = new Uint8Array([last, len & 0xff, len >> 8, (~len) & 0xff, ((~len) >> 8) & 0xff]);
    blocks.push(hdr, raw.subarray(off, off + len));
    if (last) break;
  }
  let a = 1, b = 0;
  for (let i = 0; i < raw.length; i++) {
    a = (a + raw[i]) % 65521;
    b = (b + a) % 65521;
  }
  const adler = ((b << 16) | a) >>> 0;
  blocks.push(new Uint8Array([adler >>> 24, (adler >>> 16) & 0xff, (adler >>> 8) & 0xff, adler & 0xff]));
  const idat = concat(blocks);

  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, w);
  dv.setUint32(4, h);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return concat([
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', new Uint8Array(0)),
  ]);
}

function concat(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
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

let crcTable: Uint32Array | null = null;
function crc32(bytes: Uint8Array): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = crcTable[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Transparent canvas with an opaque rectangle and a disc, like a logo on a cut-out background. */
export function synthLogo(w: number, h: number): Uint8Array {
  const v = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (x >= w * 0.1 && x < w * 0.4 && y >= h * 0.1 && y < h * 0.4) v.set([220, 30, 30, 255], i);
      const dx = x - w * 0.7;
      const dy = y - h * 0.6;
      if (Math.hypot(dx, dy) < w * 0.2) v.set([30, 60, 220, 255], i);
    }
  }
  return v;
}

// ---------------------------------------------------------------- decode + raster (regression tests only)

/** Decode a non-interlaced 8-bit RGBA PNG (colour type 6) to straight RGBA. Test-only; throws on other formats. */
export function decodePng(bytes: Uint8Array): { w: number; h: number; rgba: Uint8Array } {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let p = 8;
  let w = 0, h = 0, bitDepth = 0, colorType = 0, interlace = 0;
  const idat: Uint8Array[] = [];
  while (p + 8 <= bytes.length) {
    const len = dv.getUint32(p);
    const type = String.fromCharCode(...bytes.subarray(p + 4, p + 8));
    const data = bytes.subarray(p + 8, p + 8 + len);
    if (type === 'IHDR') {
      w = dv.getUint32(p + 8);
      h = dv.getUint32(p + 12);
      bitDepth = data[8];
      colorType = data[9];
      interlace = data[12];
    } else if (type === 'IDAT') {
      idat.push(data);
    }
    p += 12 + len;
  }
  if (bitDepth !== 8 || colorType !== 6 || interlace !== 0) {
    throw new Error(`decodePng: unsupported PNG (depth ${bitDepth}, colour type ${colorType}, interlace ${interlace})`);
  }
  const raw = inflateSync(concat(idat));
  const stride = w * 4;
  const out = new Uint8Array(h * stride);
  for (let y = 0; y < h; y++) {
    const filter = raw[y * (stride + 1)];
    const src = y * (stride + 1) + 1;
    for (let x = 0; x < stride; x++) {
      const r = raw[src + x];
      const a = x >= 4 ? out[y * stride + x - 4] : 0;
      const b = y > 0 ? out[(y - 1) * stride + x] : 0;
      const c = x >= 4 && y > 0 ? out[(y - 1) * stride + x - 4] : 0;
      let v: number;
      if (filter === 0) v = r;
      else if (filter === 1) v = r + a;
      else if (filter === 2) v = r + b;
      else if (filter === 3) v = r + ((a + b) >> 1);
      else if (filter === 4) {
        const pp = a + b - c;
        const pa = Math.abs(pp - a), pb = Math.abs(pp - b), pc = Math.abs(pp - c);
        v = r + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
      } else throw new Error(`decodePng: bad filter ${filter}`);
      out[y * stride + x] = v & 255;
    }
  }
  return { w, h, rgba: out };
}

/**
 * Rasterise the `<path d fill>` elements of a traced SVG fragment (document order, painter's model) into straight
 * RGBA at w x h. Pixel-centre sampling, no anti-aliasing, fill-rule nonzero unless fill-rule="evenodd".
 * Supports the M/L/H/V/C/S/Q/Z commands (absolute and relative) that VTracer emits. Test-only.
 */
export function rasterizeSvgPaths(svg: string, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h * 4);
  for (const m of svg.matchAll(/<path\b([^>]*)\/?>/g)) {
    const attrs = m[1];
    const d = /\sd="([^"]*)"/.exec(attrs)?.[1];
    if (!d) continue;
    const fillAttr = /\sfill="([^"]*)"/.exec(attrs)?.[1] ?? '#000000';
    const rgb = parseHexColour(fillAttr);
    if (!rgb) continue;
    const evenOdd = /fill-rule="evenodd"/.test(attrs);
    const edges = pathEdges(d);
    if (edges.length === 0) continue;
    fillEdges(edges, w, h, evenOdd, (xa, row, xb) => {
      for (let x = xa; x < xb; x++) {
        const i = (row * w + x) * 4;
        out[i] = rgb[0];
        out[i + 1] = rgb[1];
        out[i + 2] = rgb[2];
        out[i + 3] = 255;
      }
    });
  }
  return out;
}

function parseHexColour(s: string): [number, number, number] | null {
  const t = s.trim();
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(t);
  if (short) return [parseInt(short[1] + short[1], 16), parseInt(short[2] + short[2], 16), parseInt(short[3] + short[3], 16)];
  const full = /^#([0-9a-f]{6})$/i.exec(t);
  if (full) return [parseInt(full[1].slice(0, 2), 16), parseInt(full[1].slice(2, 4), 16), parseInt(full[1].slice(4, 6), 16)];
  return null;
}

/** Flatten a path `d` into line edges [x0, y0, x1, y1] (closed implicitly, as SVG fills do). */
function pathEdges(d: string): Float64Array {
  const tok = d.match(/[MmLlHhVvCcSsQqZz]|-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?/g) ?? [];
  const edges: number[] = [];
  let i = 0, cmd = '', cx = 0, cy = 0, sx = 0, sy = 0, lastCtrlX = 0, lastCtrlY = 0, lastCmd = '';
  const num = () => Number(tok[i++]);
  const line = (x: number, y: number) => {
    if (x !== cx || y !== cy) edges.push(cx, cy, x, y);
    cx = x;
    cy = y;
  };
  const cubic = (x1: number, y1: number, x2: number, y2: number, x: number, y: number) => {
    const N = 12;
    const x0 = cx, y0 = cy;
    for (let k = 1; k <= N; k++) {
      const t = k / N, u = 1 - t;
      const px = u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x;
      const py = u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y;
      line(px, py);
    }
    lastCtrlX = x2;
    lastCtrlY = y2;
  };
  const quad = (x1: number, y1: number, x: number, y: number) => {
    cubic(cx + (2 / 3) * (x1 - cx), cy + (2 / 3) * (y1 - cy), x + (2 / 3) * (x1 - x), y + (2 / 3) * (y1 - y), x, y);
  };
  while (i < tok.length) {
    if (/^[A-Za-z]$/.test(tok[i])) cmd = tok[i++];
    const rel = cmd === cmd.toLowerCase();
    const ox = rel ? cx : 0, oy = rel ? cy : 0;
    switch (cmd.toUpperCase()) {
      case 'M': {
        cx = num() + ox; cy = num() + oy; sx = cx; sy = cy;
        cmd = rel ? 'l' : 'L'; // subsequent pairs are implicit lineto
        break;
      }
      case 'L': line(num() + ox, num() + oy); break;
      case 'H': line(num() + (rel ? cx : 0), cy); break;
      case 'V': line(cx, num() + (rel ? cy : 0)); break;
      case 'C': {
        const x1 = num() + ox, y1 = num() + oy, x2 = num() + ox, y2 = num() + oy, x = num() + ox, y = num() + oy;
        cubic(x1, y1, x2, y2, x, y);
        break;
      }
      case 'S': {
        const x1 = lastCmd === 'C' || lastCmd === 'S' ? 2 * cx - lastCtrlX : cx;
        const y1 = lastCmd === 'C' || lastCmd === 'S' ? 2 * cy - lastCtrlY : cy;
        const x2 = num() + ox, y2 = num() + oy, x = num() + ox, y = num() + oy;
        cubic(x1, y1, x2, y2, x, y);
        break;
      }
      case 'Q': {
        const x1 = num() + ox, y1 = num() + oy, x = num() + ox, y = num() + oy;
        quad(x1, y1, x, y);
        break;
      }
      case 'Z': line(sx, sy); cx = sx; cy = sy; break;
      default: throw new Error(`rasterizeSvgPaths: unsupported command ${cmd}`);
    }
    lastCmd = cmd.toUpperCase();
  }
  return Float64Array.from(edges);
}

/** Scanline fill: calls span(xStart, row, xEnd) for each run of covered pixel centres. */
function fillEdges(
  e: Float64Array, w: number, h: number, evenOdd: boolean,
  span: (x0: number, row: number, x1: number) => void,
): void {
  let minY = Infinity, maxY = -Infinity;
  for (let k = 0; k < e.length; k += 4) {
    minY = Math.min(minY, e[k + 1], e[k + 3]);
    maxY = Math.max(maxY, e[k + 1], e[k + 3]);
  }
  const rowStart = Math.max(0, Math.ceil(minY - 0.5));
  const rowEnd = Math.min(h - 1, Math.floor(maxY - 0.5));
  const xs: { x: number; dir: number }[] = [];
  for (let row = rowStart; row <= rowEnd; row++) {
    const yc = row + 0.5;
    xs.length = 0;
    for (let k = 0; k < e.length; k += 4) {
      const ya = e[k + 1], yb = e[k + 3];
      if (ya === yb) continue;
      const lo = Math.min(ya, yb), hi = Math.max(ya, yb);
      if (yc < lo || yc >= hi) continue;
      const t = (yc - ya) / (yb - ya);
      xs.push({ x: e[k] + t * (e[k + 2] - e[k]), dir: yb > ya ? 1 : -1 });
    }
    if (xs.length < 2) continue;
    xs.sort((a, b) => a.x - b.x);
    let wind = 0;
    for (let k = 0; k < xs.length - 1; k++) {
      wind += xs[k].dir;
      const inside = evenOdd ? (wind & 1) !== 0 : wind !== 0;
      if (!inside) continue;
      // pixel columns whose centre (x + 0.5) lies in [xs[k].x, xs[k+1].x)
      const a = Math.max(0, Math.ceil(xs[k].x - 0.5));
      const b = Math.min(w, Math.ceil(xs[k + 1].x - 0.5));
      if (b > a) span(a, row, b);
    }
  }
}

/**
 * Checks of a traced product-ad accent-shapes layer against its source (1152x864, semi-transparent shapes).
 * - coral: source pixels inside the coral fill (coral colour, alpha >= 120) must be painted;
 * - shadow: the dark blue shadow under the orange ring (alpha >= 96) must be painted, not reduced to a stray dot;
 * - no dark paint over coral: painted pixels over source coral must not be dark;
 * - colour PSNR over pixels both the source and the trace call opaque.
 */
export function accentLayerChecks(markup: string, src: { w: number; h: number; rgba: Uint8Array }) {
  const { w, h } = src;
  const out = rasterizeSvgPaths(markup, w, h);
  const s = src.rgba;
  const at = (i: number) => i * 4;
  let coral = 0, coralPainted = 0, coralDark = 0, band = 0, bandPainted = 0;
  let shadow = 0, shadowPainted = 0;
  let se = 0, n = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, k = at(i);
    const R = s[k], G = s[k + 1], B = s[k + 2], A = s[k + 3];
    const painted = out[k + 3] === 255;
    if (A >= 120 && R >= 245 && G >= 140 && G <= 185 && B >= 125 && B <= 170) {
      coral++;
      if (painted) coralPainted++;
      if (y >= 380) {
        band++;
        if (painted) bandPainted++;
      }
      if (painted && out[k] + out[k + 1] + out[k + 2] < 450) coralDark++;
    }
    if (x < 240 && y >= 700 && y < 800 && A >= 96 && R + G + B < 330) {
      shadow++;
      if (painted) shadowPainted++;
    }
    if (A >= 128 && painted) {
      n++;
      for (let c = 0; c < 3; c++) se += (s[k + c] - out[k + c]) ** 2;
    }
  }
  const colourPsnr = n === 0 ? 0 : 10 * Math.log10((255 * 255) / Math.max(1e-9, se / (3 * n)));
  return {
    coralCoverage: coral ? coralPainted / coral : 1,
    coralDark,
    coralTotal: coral,
    /** Coverage of the coral's lower band (y >= 380), where the old 128 cut carved the notch. */
    coralBandCoverage: band ? bandPainted / band : 1,
    shadowCoverage: shadow ? shadowPainted / shadow : 1,
    shadowTotal: shadow,
    colourPsnr,
  };
}

