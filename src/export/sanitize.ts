// Allow-list SVG sanitizer (owner A4). Pure string tokenizer: no DOM needed, so it behaves the
// same in the browser, in workers and in node tests.
//
// Policy:
// - Only the elements in ELEMENT_ATTRS are emitted. Any other element (script, style, a, use,
//   foreignObject, animate, set, filter, unknown...) is dropped together with its whole subtree.
// - Only the attributes listed for that element (plus COMMON_ATTRS) are emitted. `style`, `on*`
//   and anything namespaced outside the allow-list are dropped.
// - Attribute and text values are entity-decoded, validated, and re-escaped. Values containing
//   javascript:/vbscript:/expression(/@import, '<', or a url() other than url(#local) are dropped.
// - href/xlink:href only points at '#id' or, on <image> only, at data:image/png;base64 payloads.
//   <image> is removed unless `allowImages` is set.
// - Output is self-contained: it never uses a namespace prefix that its caller has to declare.
//   xlink:href is emitted as SVG 2 `href`; every other prefixed attribute (inkscape:*, unknown) is dropped,
//   except xml:* (always bound) and xmlns:* declarations on the root. Callers strip the root (see
//   finalizeMarkup), so inner markup must parse when wrapped in a bare <svg xmlns="..."> element.
// - Comments, processing instructions, CDATA, DOCTYPE and entity declarations are removed.
//   Unknown entity references are escaped as text, so they cannot expand.
// - Open elements are closed so the output is well-formed.

export interface SanitizeOptions {
  /** Keep <image> elements whose href is a data:image/png;base64 payload. Default false. */
  allowImages?: boolean;
}

const COMMON_ATTRS = [
  'id', 'fill', 'fill-opacity', 'fill-rule', 'stroke', 'stroke-width', 'stroke-opacity',
  'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit', 'stroke-dasharray', 'opacity',
  'transform', 'clip-path', 'clip-rule', 'mask', 'display', 'visibility',
  'stop-color', 'stop-opacity', 'offset',
] as const;

const TEXT_ATTRS = [
  'x', 'y', 'dx', 'dy', 'font-family', 'font-size', 'font-weight', 'font-style',
  'letter-spacing', 'text-anchor', 'dominant-baseline', 'xml:space',
] as const;

/** Element → extra attributes (on top of COMMON_ATTRS). Presence here = element is allowed. */
export const ELEMENT_ATTRS: Readonly<Record<string, readonly string[]>> = {
  svg: ['version', 'width', 'height', 'viewBox', 'preserveAspectRatio', 'xmlns', 'xmlns:xlink', 'xmlns:inkscape', 'x', 'y'],
  // inkscape:* needs its namespace declared on the root, which inner markup never carries (see header).
  g: [],
  path: ['d'],
  polygon: ['points'],
  polyline: ['points'],
  rect: ['x', 'y', 'width', 'height', 'rx', 'ry'],
  circle: ['cx', 'cy', 'r'],
  ellipse: ['cx', 'cy', 'rx', 'ry'],
  line: ['x1', 'y1', 'x2', 'y2'],
  text: [...TEXT_ATTRS],
  tspan: [...TEXT_ATTRS],
  defs: [],
  clipPath: ['clipPathUnits'],
  mask: ['maskUnits', 'maskContentUnits', 'x', 'y', 'width', 'height'],
  linearGradient: ['x1', 'y1', 'x2', 'y2', 'gradientUnits', 'gradientTransform', 'spreadMethod'],
  radialGradient: ['cx', 'cy', 'r', 'fx', 'fy', 'gradientUnits', 'gradientTransform', 'spreadMethod'],
  stop: [],
  title: [],
  desc: [],
  image: ['x', 'y', 'width', 'height', 'href', 'xlink:href', 'preserveAspectRatio'],
};

/** Attributes whose values are URL references (checked against url(#local) only). */
const URL_ATTRS = new Set(['fill', 'stroke', 'clip-path', 'mask']);
const PNG_DATA_URL = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/;
const LOCAL_ID = /^[A-Za-z_][A-Za-z0-9_.:-]*$/;
const LOCAL_URL = /^url\(\s*#[A-Za-z_][A-Za-z0-9_.:-]*\s*\)$/;
const PATH_DATA = /^[MmLlHhVvCcSsQqTtAaZz0-9eE.,+\-\s]*$/;
const NUM_LIST = /^[0-9eE.,+\-\s]*$/;
const TRANSFORM = /^(\s*(matrix|translate|scale|rotate|skewX|skewY)\s*\([-0-9eE.,\s]*\)\s*)*$/;
const FORBIDDEN_VALUE = /javascript:|vbscript:|expression\s*\(|@import|</i;
const ATTR_NAME = /^[A-Za-z_:][A-Za-z0-9_.:-]*$/;

const XML_ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

/** Decode the five XML entities and numeric references. Returns null on any other entity. */
export function decodeXml(s: string): string | null {
  let bad = false;
  const out = s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[A-Za-z]+);/g, (m, body: string) => {
    if (body[0] === '#') {
      const cp = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      if (!Number.isFinite(cp) || cp < 0 || cp > 0x10ffff) { bad = true; return m; }
      return String.fromCodePoint(cp);
    }
    const v = XML_ENTITIES[body];
    if (v === undefined) { bad = true; return m; }
    return v;
  });
  return bad ? null : out;
}

export function escapeText(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function escapeAttr(s: string): string {
  return escapeText(s).replace(/"/g, '&quot;');
}

/** Returns the cleaned attribute value, or null if the attribute must be dropped. */
function checkAttr(el: string, name: string, decoded: string, allowImages: boolean): string | null {
  if (name === 'id' && !LOCAL_ID.test(decoded)) return null;
  if (name === 'href' || name === 'xlink:href') {
    if (el !== 'image' || !allowImages) return null;
    const v = decoded.replace(/\s+/g, '');
    return PNG_DATA_URL.test(v) || /^#[A-Za-z_][A-Za-z0-9_.:-]*$/.test(v) ? v : null;
  }
  if (FORBIDDEN_VALUE.test(decoded)) return null;
  if (URL_ATTRS.has(name) && /url\s*\(/i.test(decoded)) {
    return LOCAL_URL.test(decoded.trim()) ? decoded.trim() : null;
  }
  if (name === 'd') return PATH_DATA.test(decoded) ? decoded : null;
  if (name === 'points') return NUM_LIST.test(decoded) ? decoded : null;
  if (name === 'transform' || name === 'gradientTransform') return TRANSFORM.test(decoded) ? decoded : null;
  if (/url\s*\(|data:/i.test(decoded)) return null;
  return decoded;
}

const TAG_RE = /<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[^\s=/>]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*(\/?)>/y;
const ATTR_RE = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

/**
 * Sanitize SVG markup against the allow-list. Returns markup (no XML declaration, no DOCTYPE,
 * no comments). Output is always well-formed.
 */
export function sanitizeSvgMarkup(markup: string, opts: SanitizeOptions = {}): string {
  const allowImages = !!opts.allowImages;
  const src = String(markup ?? '');
  const out: string[] = [];
  const open: string[] = [];
  // When inside a dropped element: its name and nesting depth.
  let skipName: string | null = null;
  let skipDepth = 0;
  let i = 0;
  const n = src.length;

  while (i < n) {
    if (src.startsWith('<!--', i)) {
      const e = src.indexOf('-->', i + 4);
      i = e < 0 ? n : e + 3;
      continue;
    }
    if (src.startsWith('<![CDATA[', i)) {
      const e = src.indexOf(']]>', i + 9);
      i = e < 0 ? n : e + 3;
      continue;
    }
    if (src.startsWith('<?', i)) {
      const e = src.indexOf('?>', i + 2);
      i = e < 0 ? n : e + 2;
      continue;
    }
    if (src.startsWith('<!', i)) {
      // DOCTYPE / ENTITY / ELEMENT declarations, including an internal subset in [...].
      let j = i + 2;
      let depth = 0;
      while (j < n) {
        const c = src[j];
        if (c === '[') depth++;
        else if (c === ']') depth--;
        else if (c === '>' && depth <= 0) break;
        j++;
      }
      i = j + 1;
      continue;
    }

    if (src[i] === '<') {
      TAG_RE.lastIndex = i;
      const m = TAG_RE.exec(src);
      if (!m) {
        // Stray '<' that does not start a tag: treat as text.
        if (skipName === null) out.push('&lt;');
        i++;
        continue;
      }
      i = TAG_RE.lastIndex;
      const closing = m[1] === '/';
      const name = m[2];
      const attrText = m[3] ?? '';
      const selfClosing = m[4] === '/';

      if (skipName !== null) {
        if (name === skipName) {
          if (closing) skipDepth--;
          else if (!selfClosing) skipDepth++;
          if (skipDepth === 0) skipName = null;
        }
        continue;
      }

      const allowed = Object.prototype.hasOwnProperty.call(ELEMENT_ATTRS, name) && !(name === 'image' && !allowImages);
      if (closing) {
        const top = open.lastIndexOf(name);
        if (allowed && top >= 0) {
          while (open.length > top) out.push(`</${open.pop()}>`);
        }
        continue;
      }
      if (!allowed) {
        if (!selfClosing) {
          skipName = name;
          skipDepth = 1;
        }
        continue;
      }

      const extra = ELEMENT_ATTRS[name];
      const allowedNames = new Set<string>([...COMMON_ATTRS, ...extra]);
      const attrs: string[] = [];
      const seen = new Set<string>();
      let hasHref = false;
      ATTR_RE.lastIndex = 0;
      let am: RegExpExecArray | null;
      while ((am = ATTR_RE.exec(attrText)) !== null) {
        const aname = am[1];
        const raw = am[2] ?? am[3] ?? am[4];
        if (raw === undefined || !ATTR_NAME.test(aname) || !allowedNames.has(aname)) continue;
        // xlink:href is written as SVG 2 href so the output never needs the xlink namespace declared.
        const outName = aname === 'xlink:href' ? 'href' : aname;
        if (seen.has(outName)) continue;
        seen.add(outName);
        const decoded = decodeXml(raw);
        if (decoded === null) continue;
        const v = checkAttr(name, aname, decoded, allowImages);
        if (v === null) continue;
        if (outName === 'href') hasHref = true;
        attrs.push(` ${outName}="${escapeAttr(v)}"`);
      }
      // An <image> without a usable href is meaningless; drop it entirely.
      if (name === 'image' && !hasHref) {
        if (!selfClosing) {
          skipName = name;
          skipDepth = 1;
        }
        continue;
      }
      if (selfClosing) {
        out.push(`<${name}${attrs.join('')}/>`);
      } else {
        out.push(`<${name}${attrs.join('')}>`);
        open.push(name);
      }
      continue;
    }

    // Text run up to the next '<'.
    const next = src.indexOf('<', i);
    const end = next < 0 ? n : next;
    if (skipName === null) {
      const decoded = decodeXml(src.slice(i, end));
      if (decoded !== null) out.push(escapeText(decoded));
    }
    i = end;
  }

  while (open.length) out.push(`</${open.pop()}>`);
  return out.join('');
}

/** Returns the markup with local id references rewritten to `prefix + id` (for collision-free ids). */
export function prefixIds(markup: string, prefix: string): string {
  return markup
    .replace(/\bid="([^"]+)"/g, (_m, id: string) => `id="${prefix}${id}"`)
    .replace(/url\(#([^)]+)\)/g, (_m, id: string) => `url(#${prefix}${id})`)
    .replace(/\bhref="#([^"]+)"/g, (_m, id: string) => `href="#${prefix}${id}"`);
}
