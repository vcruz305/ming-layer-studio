// Merges export.raw.json (browser), reopen.json (fresh pages) and archives.json (Python checks) into export.json + export.md.
import { readFileSync, writeFileSync, statSync, readdirSync } from 'node:fs';

const RES = new URL('./results/', import.meta.url).pathname;
const EX = new URL('./examples/', import.meta.url).pathname;
const raw = JSON.parse(readFileSync(RES + 'export.raw.json', 'utf8'));
const reopen = JSON.parse(readFileSync(RES + 'reopen.json', 'utf8'));
const arch = JSON.parse(readFileSync(RES + 'archives.json', 'utf8'));
const f = (x, d = 2) => (x === null || x === undefined ? 'n/a' : typeof x === 'number' ? x.toFixed(d) : String(x));
const mb = (b) => (b / 1e6).toFixed(2) + ' MB';

// release examples on disk
const shipped = [];
for (const d of readdirSync(EX)) for (const f2 of readdirSync(EX + d)) shipped.push({ file: `bench/examples/${d}/${f2}`, bytes: statSync(EX + d + '/' + f2).size });
const shippedTotal = shipped.reduce((a, s) => a + s.bytes, 0);

const perDemo = raw.demos.map((d) => ({
  demo: d.id,
  title: d.title,
  vectorized: d.vectorized.map((v) => ({ index: v.index, name: v.name, preset: v.preset, paths: v.pathCount, bytes: v.bytes, ms: v.ms })),
  svgs: d.svgs.map((s) => ({ mode: s.mode, bytes: s.bytes, fileBytes: s.fileBytes, pathCount: s.pathCount, imageCount: s.imageCount, imageTags: s.imageTags, dataUriCount: s.dataUriCount, validateOk: s.validateOk, problems: s.problems, warnings: s.warnings, inkscape: s.inkscape, file: s.file })),
  zip: d.zip,
  ora: d.ora,
  projectBytes: d.projectBytes,
  roundTrip: { ok: d.roundTrip.ok, layers: d.roundTrip.layers, rasterCompared: d.roundTrip.rasterCompared, vectorCompared: d.roundTrip.vectorCompared, diffs: d.roundTrip.diffs },
  reopen: reopen.filter((r) => r.demo === d.id).map((r) => ({
    mode: r.mode,
    img: { vsVectorized: r.img['flat-vectorized'], vsOriginal: r.img['flat-original'] },
    inline: { vsVectorized: r.inline['flat-vectorized'], vsOriginal: r.inline['flat-original'] },
  })),
}));

const zipRows = arch.zip.map((z) => ({ file: z.file.split('/').slice(-1)[0], bytes: z.bytes, shipped: z.shipped, entries: z.entries, svgEntries: z.svgEntries, problems: z.problems }));
const oraRows = arch.ora.map((o) => ({ file: o.file.split('/').slice(-1)[0], bytes: o.bytes, firstEntry: o.firstEntry, firstEntryStored: o.firstEntryStored, mimetype: o.mimetype, stackLayersTopFirst: o.stackLayersTopFirst, problems: o.problems }));

const method = {
  build: 'vite build --config bench/vite.bench.config.mjs (production bundle of the real src/ modules)',
  vectorizedLayers: 'flat-vector and text layers only (western-set: none, all photo-gradient; product-ad: Accent shapes + Headline + Subline), each with the default preset chosen by bench/summarize-vectorize.mjs for its type; pixel-art and photo/gradient layers stay raster',
  exports: 'exportSvg(doc, raster|hybrid|vector) validated by validateSvg(); exportZip(doc) with default modes; exportOra(doc); saveProject->loadProject',
  reference: 'exportFlattenedPng(doc) of the vectorized doc (as specified) and of the original un-vectorized demo (added to show the loss from tracing)',
  quality: 'PSNR (RGBA over alpha>0 pixels, cap 100 dB) and alpha IoU at threshold 128, as in the benchmark. Reopen: <img> = drawImage(svg) at doc size in a fresh page; inline = screenshot (transparent) of the SVG opened as the top-level document in a fresh page.',
};

const sizes = {
  shipped,
  shippedTotalBytes: shippedTotal,
  shippedTotal: mb(shippedTotal),
  budgetBytes: 25e6,
  withinBudget: shippedTotal < 25e6,
  zipsNotShipped: zipRows.filter((z) => !z.shipped).map((z) => ({ file: z.file, bytes: z.bytes })),
};

const out = { generated: new Date().toISOString(), method, sizes, demos: perDemo, zips: zipRows, oras: oraRows, svgChecks: arch.svg.map((s) => ({ label: s.label, bytes: s.bytes, problems: s.problems, layerGroups: s.layerGroups, layerGroupsMissingInkscapeLayerAttrs: s.layerGroupsMissingInkscapeLayerAttrs, imageElements: s.imageElements, dataUris: s.dataUris })) };
writeFileSync(RES + 'export.json', JSON.stringify(out, null, 2) + '\n');

// ---------------- markdown
const L = [];
L.push('# Export validation (B4): real bundled demos, headless Chrome', '');
L.push('Each demo imported with `docFromDemo`; flat-vector and text layers vectorized with the benchmark default preset (see vectorize.md); everything else stays raster. Three SVG modes, ZIP, ORA and a project round-trip were produced from that same document.', '');
L.push('## Vectorized layers', '');
L.push('| demo | layer | preset | paths | bytes | ms |', '|---|---|---|---|---|---|');
for (const d of perDemo) for (const v of d.vectorized) L.push(`| ${d.demo} | ${v.name} | ${v.preset} | ${v.paths} | ${v.bytes} | ${f(v.ms, 1)} |`);
L.push('', '## SVG exports (exportSvg + validateSvg + static Inkscape checks)', '');
L.push('| demo | mode | bytes | paths | <image> | data: | validateSvg | warnings | layer groups (inkscape:groupmode=layer + label) |', '|---|---|---|---|---|---|---|---|---|');
for (const d of perDemo) for (const s of d.svgs) L.push(`| ${d.demo} | ${s.mode} | ${s.bytes} | ${s.pathCount} | ${s.imageTags} | ${s.dataUriCount} | ${s.validateOk ? 'ok' : 'FAIL: ' + s.problems.join('; ')} | ${s.warnings.length} | ${s.inkscape.topLevelGroups} (${s.inkscape.groupsMissingLayerAttrs} missing) |`);
L.push('', '## Reopened in fresh Chrome pages (PSNR dB / IoU vs exportFlattenedPng)', '');
L.push('| demo | mode | <img> vs vectorized | inline vs vectorized | <img> vs original | inline vs original | inline parse error | HTTP errors |', '|---|---|---|---|---|---|---|---|');
for (const d of perDemo) for (const r of d.reopen) {
  const iv = r.inline.vsVectorized, io = r.inline.vsOriginal;
  const rr = reopen.find((x) => x.demo === d.demo && x.mode === r.mode);
  const httpErr = [...(rr.inline['flat-vectorized'].httpErrors ?? []), ...(rr.inline['flat-original'].httpErrors ?? [])].length;
  L.push(`| ${d.demo} | ${r.mode} | ${f(r.img.vsVectorized.psnrDb)} / ${f(r.img.vsVectorized.iou, 4)} | ${f(iv.psnrDb)} / ${f(iv.iou, 4)} | ${f(r.img.vsOriginal.psnrDb)} / ${f(r.img.vsOriginal.iou, 4)} | ${f(io.psnrDb)} / ${f(io.iou, 4)} | ${iv.parseError ? 'yes' : 'no'} | ${httpErr} |`);
}
L.push('', '## ZIP and ORA', '');
L.push('| file | bytes | shipped | entries / layers | python checks |', '|---|---|---|---|---|');
for (const z of zipRows) L.push(`| ${z.file} | ${z.bytes} | ${z.shipped ? 'yes' : 'no (over 5 MB, kept in scratch)'} | ${z.entries} | ${z.problems.length ? 'FAIL: ' + z.problems.join('; ') : 'ok (manifest, no leaks, SVG checks)'} |`);
for (const o of oraRows) L.push(`| ${o.file} | ${o.bytes} | yes | ${o.stackLayersTopFirst.length} layers | ${o.problems.length ? 'FAIL: ' + o.problems.join('; ') : `ok (mimetype first & stored, stack top-first: ${o.stackLayersTopFirst.join(' > ')})`} |`);
L.push('', '## Project round-trip (saveProject -> loadProject), compared field by field and decoded raster pixels', '');
L.push('| demo | layers | raster pixels compared | vector layers compared | equal | differences |', '|---|---|---|---|---|---|');
for (const d of perDemo) L.push(`| ${d.demo} | ${d.roundTrip.layers} | ${d.roundTrip.rasterCompared} | ${d.roundTrip.vectorCompared} | ${d.roundTrip.ok ? 'yes' : 'NO'} | ${d.roundTrip.diffs.length} |`);
L.push('', '## Release examples (bench/examples)', '');
L.push('| file | bytes |', '|---|---|');
for (const s of shipped) L.push(`| ${s.file} | ${s.bytes} |`);
L.push('', `Total shipped: ${sizes.shippedTotal} (${shippedTotal} bytes) against the 25 MB budget: ${sizes.withinBudget ? 'within budget' : 'OVER BUDGET'}.`);
L.push(`Not shipped (size): ${sizes.zipsNotShipped.map((z) => `${z.file} ${mb(z.bytes)}`).join(', ') || 'none'}.`, '');
L.push('## Method', '');
for (const [k, v] of Object.entries(method)) L.push(`- **${k}**: ${v}`);
L.push('', 'Generated by bench/summarize-export.mjs from export.raw.json, reopen.json and archives.json.', '');
writeFileSync(RES + 'export.md', L.join('\n'));
console.log('wrote export.json + export.md; shipped total', shippedTotal);
