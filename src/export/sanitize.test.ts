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
