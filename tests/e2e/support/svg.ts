// Runs INSIDE the page via page.evaluate (must be self-contained; no closures over Node scope).
// Parses SVG text with the browser's own DOMParser and reports anything that violates the export rules:
// script / event handlers / javascript: or data:text/html URLs / external refs / CSS @import, url(http), expression().
export function svgSafetyReportInPage(svg: string) {
  const DISALLOWED = new Set([
    'script', 'foreignobject', 'iframe', 'embed', 'object', 'base', 'animate', 'set', 'animatemotion',
    'animatetransform', 'handler', 'listener', 'meta', 'form', 'input', 'link',
  ]);
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
  const perr = doc.getElementsByTagName('parsererror');
  const parseError = perr.length ? (perr[0].textContent ?? 'parsererror') : null;
  const els = Array.from(doc.querySelectorAll('*'));
  const events: string[] = [];
  const dangerousUrls: string[] = [];
  const externalRefs: string[] = [];
  const styleProblems: string[] = [];
  const disallowedElements: string[] = [];
  const isLocalDataImage = (v: string) => /^data:image\/(png|jpe?g|webp|gif);base64,/i.test(v);
  const norm = (v: string) => Array.from(v).filter((c) => c.charCodeAt(0) > 0x20).join('').toLowerCase();
  let images = 0;
  let paths = 0;
  let imageDataUris = 0;
  for (const el of els) {
    const ln = el.localName.toLowerCase();
    if (ln === 'image') images++;
    if (ln === 'path') paths++;
    if (DISALLOWED.has(ln)) disallowedElements.push(ln);
    if (ln === 'style') {
      const t = el.textContent ?? '';
      if (/@import/i.test(t)) styleProblems.push(`${ln}: @import`);
      if (/url\(\s*['"]?\s*(https?:|\/\/|data:text)/i.test(t)) styleProblems.push(`${ln}: external url()`);
      if (/expression\s*\(|behavior\s*:|-moz-binding/i.test(t)) styleProblems.push(`${ln}: legacy css`);
    }
    for (const a of Array.from(el.attributes)) {
      const name = a.name.toLowerCase();
      const v = a.value;
      const nv = norm(v);
      if (name.startsWith('on')) events.push(`${ln}@${a.name}`);
      if (/^(javascript|vbscript):/.test(nv) || nv.startsWith('data:text/html') || /^data:(application|text)\/(x-)?(xml|html|javascript)/.test(nv)) {
        dangerousUrls.push(`${ln}@${a.name}=${v.slice(0, 60)}`);
      }
      if (v.startsWith('data:')) imageDataUris++;
      if (name === 'href' || name.endsWith(':href') || name === 'src' || name === 'data') {
        if (v.startsWith('#')) continue;
        if (ln === 'image' && isLocalDataImage(v)) continue;
        externalRefs.push(`${ln}@${a.name}=${v.slice(0, 80)}`);
      }
      if (name === 'style' || name === 'fill' || name === 'stroke' || name === 'filter' || name === 'clip-path' || name === 'mask' || name === 'cursor') {
        if (/url\(\s*['"]?\s*(https?:|\/\/|data:text)/i.test(v)) externalRefs.push(`${ln}@${name} url()`);
        if (/expression\s*\(|behavior\s*:|-moz-binding/i.test(v)) styleProblems.push(`${ln}@${name}: legacy css`);
      }
    }
  }
  // Raw-text checks catch things the DOM may have normalised away (entities, DOCTYPE).
  const hasDoctype = /<!DOCTYPE/i.test(svg);
  const hasEntityDecl = /<!ENTITY/i.test(svg);
  return {
    parseError,
    elementCount: els.length,
    paths,
    images,
    imageDataUris,
    events,
    dangerousUrls,
    externalRefs,
    styleProblems,
    disallowedElements,
    hasDoctype,
    hasEntityDecl,
    hasDataString: svg.includes('data:'),
  };
}

export type SvgReport = ReturnType<typeof svgSafetyReportInPage>;
