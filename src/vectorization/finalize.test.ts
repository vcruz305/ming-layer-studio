// finalizeMarkup must return inner markup that parses when wrapped in a bare <svg xmlns> root (regression: the
// stripped root took its xmlns:xlink / xmlns:inkscape declarations with it, leaving unbound prefixes).
import { describe, expect, it } from 'vitest';
import { finalizeMarkup } from './index';

function parseStandalone(inner: string): string | null {
  const doc = new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg">${inner}</svg>`, 'image/svg+xml');
  const err = doc.getElementsByTagName('parsererror');
  return err.length > 0 ? (err[0].textContent ?? 'parse error') : null;
}

describe('finalizeMarkup namespace safety', () => {
  const traced =
    '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="4" height="4">' +
    '<g inkscape:groupmode="layer" inkscape:label="L"><path d="M0 0L4 0L4 4Z" fill="#ff0000"/></g>' +
    '<image xlink:href="data:image/png;base64,iVBORw0KGgo=" width="4" height="4"/>' +
    '</svg>';

  it('returns inner markup with no unbound prefixes and no image payload', () => {
    const fin = finalizeMarkup(traced, { x: 0, y: 0, w: 8, h: 8 }, 4, 4);
    expect(fin.markup).not.toMatch(/<svg\b/);
    expect(fin.markup).not.toMatch(/xlink|inkscape|<image|data:/);
    expect(fin.markup).toContain('<path d="M0 0L4 0L4 4Z" fill="#ff0000"/>');
    expect(parseStandalone(fin.markup)).toBeNull();
  });

  it('scaled output (layer bounds != trace size) still parses standalone', () => {
    const fin = finalizeMarkup(traced, { x: 3, y: 3, w: 10, h: 6 }, 4, 4);
    expect(fin.markup).toContain('<g transform="scale(2.5 1.5)">');
    expect(parseStandalone(fin.markup)).toBeNull();
  });
});
