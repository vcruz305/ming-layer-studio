// Leak guard against REAL export markup (not mocked exportSvg): the SVG root declares the Inkscape namespace, and
// the guard must allow exactly the namespace URIs and still block any other URL.
import { describe, expect, it } from 'vitest';
import { findLeaks } from './guard';

const enc = (s: string) => new TextEncoder().encode(s);
const opts = { strict: true, secrets: [] as string[] };
const ROOT =
  '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ' +
  'xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="4" height="4" viewBox="0 0 4 4">' +
  '<g id="layer-a" inkscape:groupmode="layer" inkscape:label="A"><path d="M0 0L4 0L4 4Z" fill="#ff0000"/></g></svg>';

describe('leak guard: SVG namespace allow-list', () => {
  it('allows the real export root (svg, xlink and inkscape namespaces)', () => {
    expect(findLeaks(enc(ROOT), opts)).toEqual([]);
  });

  it('still blocks any other URL, including one that starts with an allowed namespace', () => {
    expect(findLeaks(enc(ROOT + '<!-- http://evil.example/x -->'), opts)).toEqual(['URL']);
    expect(findLeaks(enc(ROOT.replace('inkscape:label="A"', 'inkscape:label="http://evil.example/x"')), opts)).toEqual(['URL']);
    expect(findLeaks(enc(ROOT.replace('<g ', '<g data-x="http://www.inkscape.org/namespaces/inkscape.evil/" ')), opts)).toEqual(['URL']);
  });

  it('blocks a localhost or private-IP endpoint hidden in a layer label of an export', () => {
    expect(findLeaks(enc(ROOT.replace('inkscape:label="A"', 'inkscape:label="http://127.0.0.1:8091/v1"')), opts)).toEqual(
      expect.arrayContaining(['URL', 'private IPv4 address']),
    );
  });
});
