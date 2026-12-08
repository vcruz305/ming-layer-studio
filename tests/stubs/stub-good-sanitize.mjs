// Validation stub (NOT product code): allow-list DOM sanitizer. Corpus test MUST pass on this.
const EL = new Set(['svg','g','path','polygon','polyline','rect','circle','ellipse','line','defs','lineargradient','radialgradient','stop','clippath']);
const AT = new Set(['d','points','x','y','x1','y1','x2','y2','cx','cy','r','rx','ry','width','height','fill','stroke','stroke-width','opacity','transform','viewbox','id','offset','stop-color','stop-opacity','clip-path','fill-rule','gradientunits','gradienttransform','stroke-linecap','stroke-linejoin','xmlns']);
export function sanitizeSvgMarkup(markup) {
  const doc = new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg">${markup}</svg>`, 'image/svg+xml');
  if (doc.getElementsByTagName('parsererror').length) return '';
  const walk = (el) => {
    for (const child of Array.from(el.children)) {
      if (!EL.has(child.localName.toLowerCase())) { child.remove(); continue; }
      for (const a of Array.from(child.attributes)) {
        const n = a.name.toLowerCase();
        const ok = AT.has(n) && !/javascript:|data:|https?:|\/\//i.test(a.value) && !/expression|@import/i.test(a.value)
          && (!/^(fill|stroke|clip-path)$/.test(n) || /^(url\(#[\w-]+\)|#[0-9a-f]{3,8}|none|[a-z]+)$/i.test(a.value));
        if (!ok) child.removeAttribute(a.name);
      }
      walk(child);
    }
  };
  const root = doc.documentElement;
  walk(root);
  const inner = Array.from(root.childNodes).map((n) => new XMLSerializer().serializeToString(n)).join('');
  return inner;
}
