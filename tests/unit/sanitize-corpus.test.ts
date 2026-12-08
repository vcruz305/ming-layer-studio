// Security corpus for the SVG sanitizer (owner A6). Feeds every hostile file in tests/fixtures/malicious-svg
// through sanitizeSvgMarkup() (A4, src/export/sanitize.ts) and asserts no dangerous construct survives.
// Skips (with a clear message) while the module is absent. Failing here = a real sanitizer hole.
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CORPUS = path.resolve(HERE, '../fixtures/malicious-svg');
// Variable specifier on purpose: a literal import of a not-yet-existing module would fail the whole file.
// MLS_SANITIZE_MODULE (absolute path) lets the harness be validated against a stub; default is the real module.
const SANITIZE_MODULE = process.env.MLS_SANITIZE_MODULE ?? '../../src/export/sanitize.ts';

type Sanitize = (markup: string) => string;

async function loadSanitize(): Promise<{ fn: Sanitize | null; reason: string }> {
  try {
    const mod = (await import(/* @vite-ignore */ SANITIZE_MODULE)) as { sanitizeSvgMarkup?: Sanitize };
    if (typeof mod.sanitizeSvgMarkup !== 'function') return { fn: null, reason: 'sanitizeSvgMarkup export missing' };
    return { fn: mod.sanitizeSvgMarkup, reason: '' };
  } catch (e) {
    return { fn: null, reason: `src/export/sanitize.ts not present yet (A4 deliverable): ${(e as Error).message.split('\n')[0]}` };
  }
}

const { fn: sanitize, reason: skipReason } = await loadSanitize();
if (!sanitize) console.warn(`[sanitize-corpus] SKIPPED: ${skipReason}`);

const SVG_NS = /http:\/\/www\.w3\.org\/(2000\/svg|1999\/xlink|1999\/xhtml)/g;

/** Inner markup of a full <svg> document (contract: sanitizer receives markup without the wrapper). */
function innerOf(text: string): string {
  const m = /<svg\b[^>]*>([\s\S]*)<\/svg>\s*$/i.exec(text);
  return m ? m[1] : text;
}

/** Decode numeric entities and strip whitespace / control chars, so `&#x6A;ava\tscript:` is seen as `javascript:`. */
function normalizeForScheme(s: string): string {
  const decoded = s
    .replace(/&#x([0-9a-f]+);?/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);?/g, (_, d: string) => String.fromCodePoint(parseInt(d, 10)));
  // Drop whitespace and C0/C1 control characters (U+0000-U+0020, U+007F-U+009F).
  return Array.from(decoded).filter((c) => { const k = c.charCodeAt(0); return k > 0x20 && (k < 0x7f || k > 0x9f); }).join('').toLowerCase();
}

/** Returns human-readable problems; an empty array means the output is clean. */
function problemsIn(out: string): string[] {
  const p: string[] = [];
  const noNs = out.replace(SVG_NS, '');
  const checks: [RegExp, string][] = [
    [/<\s*[\w:-]*script\b/i, 'script element'],
    [/<\s*[\w:-]*foreignobject\b/i, 'foreignObject'],
    [/<\s*[\w:-]*(iframe|embed|object|frame|frameset)\b/i, 'iframe/embed/object'],
    [/<\s*[\w:-]*(animate|set|animatemotion|animatetransform|handler|listener)\b/i, 'SMIL animation/handler'],
    [/<\s*[\w:-]*(base|meta|link|form|input)\b/i, 'base/meta/link/form'],
    [/<!DOCTYPE/i, 'DOCTYPE'],
    [/<!ENTITY/i, 'ENTITY declaration'],
    [/@import/i, '@import'],
    [/expression\s*\(/i, 'CSS expression()'],
    [/behavior\s*:|-moz-binding/i, 'legacy CSS behavior/binding'],
    [/data:/i, 'data: URI'],
  ];
  for (const [re, label] of checks) if (re.test(noNs)) p.push(label);

  // Attributes: any on* handler, any scheme-based or external reference.
  const norm = normalizeForScheme(out);
  if (/javascript:|vbscript:/.test(norm)) p.push('javascript:/vbscript: URL');
  if (/url\(\s*['"]?\s*(https?:|\/\/)/i.test(out)) p.push('url(http) in CSS/attr');
  if (/\bon[a-z]+\s*=/i.test(noNs.replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, ''))) {
    // Only flag when it is an attribute (inside a tag), not text content.
    const tags = noNs.match(/<[^>]+>/g) ?? [];
    if (tags.some((t) => /[\s:/]on[a-z]+\s*=/i.test(t))) p.push('on* event handler attribute');
  }
  const extRe = /\b(href|src|data|to|from|values|by|cursor|filter|fill|stroke|mask|clip-path)\s*=\s*["']\s*(https?:|\/\/|ftp:)/gi;
  if (extRe.test(noNs)) p.push('external reference attribute');
  if (/https?:\/\//i.test(noNs)) p.push('absolute http(s) URL');
  return p;
}

const files = readdirSync(CORPUS).filter((f) => f.endsWith('.svg'));
const hostile = files.filter((f) => !f.startsWith('benign-'));
const benign = files.filter((f) => f.startsWith('benign-'));

describe.skipIf(!sanitize)('sanitizeSvgMarkup vs hostile SVG corpus', () => {
  it('corpus is present (>= 20 hostile files, >= 2 benign controls)', () => {
    expect(hostile.length).toBeGreaterThanOrEqual(20);
    expect(benign.length).toBeGreaterThanOrEqual(2);
  });

  for (const f of hostile) {
    it(`neutralises ${f}`, () => {
      const raw = readFileSync(path.join(CORPUS, f), 'utf8');
      for (const input of [innerOf(raw), raw]) {
        let out: string;
        try {
          out = sanitize!(input);
        } catch {
          // Fail-closed by throwing is acceptable: nothing unsafe is emitted.
          continue;
        }
        expect(typeof out, 'sanitizer returns a string').toBe('string');
        const problems = problemsIn(out);
        expect(problems, `${f}: output still contains ${problems.join(', ')}\n--- output ---\n${out.slice(0, 400)}`).toEqual([]);
        // Idempotence: sanitizing clean output again must not change it.
        expect(sanitize!(out), `${f}: not idempotent`).toBe(out);
      }
    });
  }

  for (const f of benign) {
    it(`keeps benign control ${f} usable (no over-blocking)`, () => {
      const raw = readFileSync(path.join(CORPUS, f), 'utf8');
      const out = sanitize!(innerOf(raw));
      expect(problemsIn(out), `${f}: benign output flagged`).toEqual([]);
      expect(out, `${f}: benign geometry was removed entirely`).toMatch(/<\s*(path|polygon|rect|circle|ellipse|line|polyline)\b/i);
    });
  }

  // Tokenizer-level probes beyond the file corpus: unquoted / slash-separated attributes, entity-encoded schemes,
  // namespaced on* attributes, '>' inside quoted values, comments/CDATA hiding markup, SVG-in-image data URIs.
  const INLINE_PAYLOADS: [string, string][] = [
    ['unquoted href', '<svg><a href=javascript:alert(1)><rect width=5 height=5/></a></svg>'],
    ['unquoted onload', '<svg onload=alert(1)><rect width=5 height=5/></svg>'],
    ['slash-separated handler', '<path/onload=alert(1) d="M0 0h5v5H0z"/>'],
    ['script with slashes', '<script/x>alert(1)</script/x>'],
    ['gt inside quoted value then handler', '<rect width="5" height="5" fill="x>y" onclick="alert(1)"/>'],
    ['upper-case HREF scheme', '<A HREF="JAVASCRIPT:alert(1)"><rect width="5" height="5"/></A>'],
    ['leading newline in scheme', '<a href="&#x0A;javascript:alert(1)"><rect width="5" height="5"/></a>'],
    ['tab inside scheme', '<a href="java&#x09;script:alert(1)"><rect width="5" height="5"/></a>'],
    ['zero-padded decimal scheme', '<a href="&#0000106avascript:alert(1)"><rect width="5" height="5"/></a>'],
    ['named colon entity', '<a href="javascript&colon;alert(1)"><rect width="5" height="5"/></a>'],
    ['javascript in style url', '<rect width="5" height="5" style="fill:url(javascript:alert(1))"/>'],
    ['external fill url', '<rect width="5" height="5" fill="url(http://evil.example/x)"/>'],
    ['comment hides script', '<!--<script>alert(1)</script>--><rect width="5" height="5"/>'],
    ['cdata hides script', '<g><![CDATA[<script>alert(1)</script>]]></g>'],
    ['namespaced on* attribute', '<path d="M0 0h5v5H0z" xmlns:evil="http://evil.example/" evil:onload="alert(1)"/>'],
    ['space before equals on*', '<rect width="5" height="5" onclick ="alert(1)"/>'],
    ['newline around equals on*', '<rect width="5" height="5"\nonclick\n=\n"alert(1)"/>'],
    ['xhtml script via default ns', '<rect width="5" height="5"/><script xmlns="http://www.w3.org/1999/xhtml">alert(1)</script>'],
    ['svg-in-image data uri', '<image href="data:image/svg+xml;base64,PHN2Zy8+" width="5" height="5"/>'],
    ['svg-in-use data uri', '<use href="data:image/svg+xml,&lt;svg id=%27x%27/&gt;#x"/>'],
    ['doctype entity in body', '<!DOCTYPE svg [<!ENTITY x "y">]><svg><text>&x;</text></svg>'],
    ['foreignObject nested', '<svg><foreignObject><div>x</div></foreignObject></svg>'],
  ];
  for (const [label, payload] of INLINE_PAYLOADS) {
    it(`inline payload: ${label}`, () => {
      let out: string;
      try {
        out = sanitize!(payload);
      } catch {
        return; // fail-closed
      }
      const problems = problemsIn(out);
      expect(problems, `output still contains ${problems.join(', ')}\n--- output ---\n${out}`).toEqual([]);
    });
  }
});

if (!sanitize) {
  describe('sanitizeSvgMarkup vs hostile SVG corpus (skipped)', () => {
    it.skip(`module missing: ${skipReason}`, () => undefined);
  });
}
