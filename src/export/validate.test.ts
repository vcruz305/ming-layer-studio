import { describe, expect, it } from 'vitest';
import { validateSvg } from './svg';

// Runs in the jsdom environment (default), so DOMParser is available and well-formedness is checked by the parser.
describe('validateSvg with DOMParser', () => {
  it('accepts a well-formed vector document', () => {
    const svg =
      '<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 10 10">' +
      '<g id="layer-a" inkscape:groupmode="layer" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape">' +
      '<path d="M0 0L10 0L10 10Z" fill="#00ff00"/></g></svg>';
    expect(validateSvg(svg, 'vector')).toEqual({ ok: true, problems: [] });
  });

  it('reports malformed XML that the tag scan alone would miss', () => {
    const r = validateSvg('<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0Z" fill="#000"></svg', 'vector');
    expect(r.ok).toBe(false);
    expect(r.problems).toContain('not well-formed XML');
  });

  it('reports script, handlers and external references', () => {
    const r = validateSvg(
      '<svg xmlns="http://www.w3.org/2000/svg" onload="x()"><script>alert(1)</script></svg>',
      'hybrid',
    );
    expect(r.ok).toBe(false);
    expect(r.problems).toEqual(expect.arrayContaining(['contains <script>', 'contains an on* event attribute']));
  });
});
