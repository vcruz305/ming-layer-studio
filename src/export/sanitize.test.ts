import { describe, expect, it } from 'vitest';
import { decodeXml, prefixIds, sanitizeSvgMarkup } from './sanitize';

const CLEAN_SHAPE = '<path d="M0 0L10 0L10 10Z" fill="#ff0000"/>';

describe('sanitizeSvgMarkup: malicious corpus', () => {
  const corpus: [string, string, string[]][] = [
    ['inline script', '<svg><script>alert(1)</script><path d="M0 0L1 1"/></svg>', ['<script', 'alert']],
    ['onload attribute', '<svg onload="alert(1)"><path d="M0 0L1 1" onclick="x()"/></svg>', ['onload', 'onclick', 'alert']],
    ['foreignObject', '<svg><foreignObject><iframe src="javascript:alert(1)"/></foreignObject><path d="M0 0"/></svg>', ['foreignObject', 'iframe', 'javascript']],
    ['javascript: href on a', '<svg><a href="javascript:alert(1)"><path d="M0 0"/></a></svg>', ['<a', 'javascript']],
    ['javascript: via xlink:href', '<svg><path d="M0 0" xlink:href="javascript:alert(1)"/></svg>', ['xlink', 'javascript']],
    ['entity-encoded javascript:', '<svg><path d="M0 0" fill="&#106;avascript:alert(1)"/></svg>', ['javascript', 'alert']],
    ['external image href', '<svg><image href="https://evil.example/x.png" width="10" height="10"/></svg>', ['<image', 'evil.example']],
    ['use with remote href', '<svg><use href="http://evil.example/x.svg#a"/><path d="M0 0"/></svg>', ['<use', 'evil.example']],
    ['style @import', '<svg><style>@import url(http://evil.example/x.css); path{fill:url(http://evil.example/p)}</style><path d="M0 0"/></svg>', ['<style', '@import', 'evil.example']],
    ['style attribute', '<svg><rect style="fill:url(http://evil.example/x)" width="1" height="1"/></svg>', ['style=', 'evil.example']],
    ['external fill url', '<svg><path d="M0 0" fill="url(http://evil.example/x.svg#a)"/></svg>', ['evil.example', 'url(']],
    ['DOCTYPE with external entity', '<!DOCTYPE svg [<!ENTITY x SYSTEM "file:///etc/passwd">]><svg>&x;<path d="M0 0"/></svg>', ['DOCTYPE', 'ENTITY', 'file:', '/etc/passwd']],
    ['CDATA script', '<svg><![CDATA[<script>alert(1)</script>]]><path d="M0 0"/></svg>', ['CDATA', 'alert']],
    ['animate set href', '<svg><a><animate attributeName="href" to="javascript:alert(1)"/></a><path d="M0 0"/></svg>', ['animate', 'javascript']],
    ['SCRIPT upper-case', '<svg><SCRIPT>alert(1)</SCRIPT><path d="M0 0"/></svg>', ['SCRIPT', 'alert']],
    ['data svg image', '<svg><image href="data:image/svg+xml;base64,PHN2Zy8+" width="1" height="1"/></svg>', ['data:', 'PHN2']],
    ['comment hiding', '<svg><!-- <script>alert(1)</script> --><path d="M0 0"/></svg>', ['<script', 'alert']],
    ['path data injection', '<svg><path d="M0 0 javascript:alert(1)"/></svg>', ['javascript']],
    ['id injection', '<svg><path id="a&quot;onload=x" d="M0 0"/></svg>', ['onload']],
    ['unknown element with script child', '<svg><foo><script>alert(1)</script></foo><path d="M0 0"/></svg>', ['<foo', '<script', 'alert']],
    ['stray less-than', '<svg><path d="M0 0"/><<script>alert(1)</script></svg>', ['<script', 'alert']],
  ];

  for (const [name, input, forbidden] of corpus) {
    it(`${name}`, () => {
      const out = sanitizeSvgMarkup(input);
      for (const bad of forbidden) {
        expect(out, `output still contains "${bad}": ${out}`).not.toContain(bad);
      }
    });
  }

  it('image is dropped unless allowImages and the href is a PNG data URI', () => {
    const png = 'data:image/png;base64,iVBORw0KGgo=';
    expect(sanitizeSvgMarkup(`<image href="${png}" width="1" height="1"/>`)).toBe('');
    expect(sanitizeSvgMarkup(`<image href="${png}" width="1" height="1"/>`, { allowImages: true }))
      .toContain(`href="${png}"`);
    expect(sanitizeSvgMarkup('<image href="data:image/svg+xml;base64,PHN2Zy8+"/>', { allowImages: true })).toBe('');
    expect(sanitizeSvgMarkup('<image href="http://evil.example/x.png"/>', { allowImages: true })).toBe('');
  });

  it('keeps the legitimate vector content and local url(#id) references', () => {
    const input =
      '<?xml version="1.0"?><!-- Generator --><svg version="1.1" xmlns="http://www.w3.org/2000/svg" width="10" height="10">' +
      '<defs><linearGradient id="g"><stop offset="0" stop-color="#fff"/></linearGradient>' +
      '<clipPath id="c"><rect x="0" y="0" width="5" height="5"/></clipPath></defs>' +
      '<g transform="translate(1 2) rotate(3)"><path d="M0 0L10 0L10 10Z" fill="url(#g)" clip-path="url(#c)"/></g>' +
      '<text x="1" y="2" font-family="Inter, &quot;Helvetica&quot;" font-size="12">hi <tspan>there</tspan></text>' +
      '</svg>';
    const out = sanitizeSvgMarkup(input);
    expect(out).toContain('<linearGradient id="g">');
    expect(out).toContain('<stop offset="0" stop-color="#fff"/>');
    expect(out).toContain('<clipPath id="c">');
    expect(out).toContain('fill="url(#g)"');
    expect(out).toContain('clip-path="url(#c)"');
    expect(out).toContain('transform="translate(1 2) rotate(3)"');
    expect(out).toContain('font-family="Inter, &quot;Helvetica&quot;"');
    expect(out).toContain('<tspan>there</tspan>');
    expect(out).not.toContain('<?xml');
    expect(out).not.toContain('Generator');
  });

  it('output is well-formed (open elements are closed)', () => {
    const out = sanitizeSvgMarkup('<svg><g><path d="M0 0L1 1"/>');
    expect(out).toBe('<svg><g><path d="M0 0L1 1"/></g></svg>');
  });

  it('round-trips a clean path unchanged', () => {
    expect(sanitizeSvgMarkup(CLEAN_SHAPE)).toBe(CLEAN_SHAPE);
  });

  it('decodes entities and refuses unknown named ones', () => {
    expect(decodeXml('a&amp;b&#x41;&#66;')).toBe('a&bAB');
    expect(decodeXml('&nbsp;')).toBeNull();
  });

  it('prefixIds rewrites ids, url(#) and href="#" references together', () => {
    const out = prefixIds('<g id="a"><path fill="url(#a)"/><use href="#a"/></g>', 'v3-');
    expect(out).toBe('<g id="v3-a"><path fill="url(#v3-a)"/><use href="#v3-a"/></g>');
  });
});

/** Parses inner markup the way a consumer does: wrapped in a bare SVG root that declares only the default namespace. */
function parseStandalone(inner: string): string | null {
  if (typeof DOMParser === 'undefined') return null;
  const doc = new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg">${inner}</svg>`, 'image/svg+xml');
  const err = doc.getElementsByTagName('parsererror');
  return err.length > 0 ? (err[0].textContent ?? 'parse error') : null;
}

/** Strip the root element the way finalizeMarkup does (regex, not a DOM). */
function innerOf(out: string): string {
  return out.replace(/^\s*<svg\b[^>]*>/, '').replace(/<\/svg>\s*$/, '');
}

const PNG_DATA = 'data:image/png;base64,iVBORw0KGgo=';

describe('sanitizeSvgMarkup output is self-contained (namespace prefixes)', () => {
  it('xlink:href on an image is emitted as href, so inner markup parses without the root declaration', () => {
    const root =
      `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">` +
      `<image xlink:href="${PNG_DATA}" width="2" height="2"/><path d="M0 0L1 1"/></svg>`;
    const out = sanitizeSvgMarkup(root, { allowImages: true });
    expect(out).toContain(`<image href="${PNG_DATA}" width="2" height="2"/>`);
    expect(out).not.toContain('xlink:');
    expect(parseStandalone(innerOf(out))).toBeNull();
  });

  it('xlink:href without allowImages is dropped, not left dangling', () => {
    const out = sanitizeSvgMarkup(`<image xlink:href="${PNG_DATA}" width="2" height="2"/><path d="M0 0L1 1"/>`);
    expect(out).toBe('<path d="M0 0L1 1"/>');
    expect(parseStandalone(out)).toBeNull();
  });

  it('when both href and xlink:href are present, exactly one href is emitted', () => {
    const out = sanitizeSvgMarkup(
      `<image xlink:href="${PNG_DATA}" href="${PNG_DATA}" width="2" height="2"/>`,
      { allowImages: true },
    );
    expect(out.match(/\shref=/g)?.length).toBe(1);
    expect(parseStandalone(out)).toBeNull();
  });

  it('inkscape:* attributes on g are dropped (their namespace is never in inner markup)', () => {
    const input = '<g inkscape:groupmode="layer" inkscape:label="Layer 1" id="a"><path d="M0 0L1 1"/></g>';
    const out = sanitizeSvgMarkup(input);
    expect(out).toBe('<g id="a"><path d="M0 0L1 1"/></g>');
    expect(parseStandalone(out)).toBeNull();
  });

  it('unknown prefixed attributes never survive, whatever the prefix', () => {
    const out = sanitizeSvgMarkup('<path d="M0 0L1 1" foo:bar="1" evil:href="javascript:x"/>');
    expect(out).toBe('<path d="M0 0L1 1"/>');
    expect(parseStandalone(out)).toBeNull();
    // xml: is always bound, so xml:space on text stays.
    expect(sanitizeSvgMarkup('<text xml:space="preserve" x="1" y="2">a</text>')).toBe('<text xml:space="preserve" x="1" y="2">a</text>');
  });

  it('keeps the root xmlns declarations when the root itself is kept (they are declarations, so they parse)', () => {
    const out = sanitizeSvgMarkup(
      '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape"><path d="M0 0L1 1"/></svg>',
    );
    expect(out).toContain('xmlns:xlink="http://www.w3.org/1999/xlink"');
    expect(parseStandalone(innerOf(out))).toBeNull();
  });

  it('is idempotent for xlink input (second pass changes nothing)', () => {
    const once = sanitizeSvgMarkup(`<image xlink:href="${PNG_DATA}" width="2" height="2"/>`, { allowImages: true });
    expect(sanitizeSvgMarkup(once, { allowImages: true })).toBe(once);
  });
});
