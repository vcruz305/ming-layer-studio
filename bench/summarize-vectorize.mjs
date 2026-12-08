// Aggregates bench/results/vectorize.raw.jsonl into vectorize.json + vectorize.md (B4). Pure Node, no deps.
import { readFileSync, writeFileSync } from 'node:fs';

const DIR = new URL('./results/', import.meta.url).pathname;
const rows = readFileSync(DIR + 'vectorize.raw.jsonl', 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const env = JSON.parse(readFileSync(DIR + 'vectorize.env.json', 'utf8'));
const PRESETS = ['logo', 'flat', 'pixel', 'detailed', 'photo'];

// Layer types (decided from the demo art, see report): flat vector art, pixel art, text, photographic/gradient.
function typeOf(demo, name) {
  if (demo === 'retro-scene') return 'pixel-art';
  if (demo === 'western-set') return 'photo-gradient'; // all seven layers are photographic / painted
  if (demo === 'product-ad') {
    if (/text/i.test(name)) return 'text';
    if (/accent/i.test(name)) return 'flat-vector';
    return 'photo-gradient';
  }
  throw new Error('unknown demo ' + demo);
}

const median = (xs) => {
  const s = xs.filter((x) => x !== null && Number.isFinite(x)).sort((a, b) => a - b);
  if (!s.length) return null;
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const mn = (xs) => Math.min(...xs.filter((x) => x !== null && Number.isFinite(x)));
const mx = (xs) => Math.max(...xs.filter((x) => x !== null && Number.isFinite(x)));
const r = (x, d = 2) => (x === null || x === undefined ? null : Math.round(x * 10 ** d) / 10 ** d);
const stat = (xs, d = 2) => ({ median: r(median(xs), d), min: r(mn(xs), d), max: r(mx(xs), d) });

// Per-layer timing = median of the repeated runs (in-worker trace ms, and end-to-end wall ms).
for (const row of rows) {
  row.msMed = median(row.runs.map((x) => x.ms));
  row.wallMed = median(row.runs.map((x) => x.wall));
  row.type = typeOf(row.demo, row.layer);
}

const byPreset = PRESETS.map((p) => {
  const rs = rows.filter((x) => x.preset === p);
  return {
    preset: p,
    layers: rs.length,
    ms: stat(rs.map((x) => x.msMed), 1),
    wallMs: stat(rs.map((x) => x.wallMed), 1),
    pathCount: stat(rs.map((x) => x.pathCount), 0),
    bytes: stat(rs.map((x) => x.bytes), 0),
    psnrDb: stat(rs.map((x) => x.psnrDb)),
    colorPsnrDb: stat(rs.map((x) => x.colorPsnrDb)),
    iou: stat(rs.map((x) => x.iou), 4),
    totalBytes: rs.reduce((a, x) => a + x.bytes, 0),
    totalPaths: rs.reduce((a, x) => a + x.pathCount, 0),
    totalMsMedian: r(rs.reduce((a, x) => a + x.msMed, 0), 1),
  };
});

const perDemo = [];
for (const d of new Set(rows.map((x) => x.demo))) {
  for (const p of PRESETS) {
    const rs = rows.filter((x) => x.demo === d && x.preset === p);
    perDemo.push({
      demo: d,
      preset: p,
      layers: rs.length,
      totalMsMedian: r(rs.reduce((a, x) => a + x.msMed, 0), 1),
      totalBytes: rs.reduce((a, x) => a + x.bytes, 0),
      totalPaths: rs.reduce((a, x) => a + x.pathCount, 0),
      medianPsnrDb: r(median(rs.map((x) => x.psnrDb))),
      medianColorPsnrDb: r(median(rs.map((x) => x.colorPsnrDb))),
      medianIou: r(median(rs.map((x) => x.iou)), 4),
    });
  }
}

// Per layer-type medians, then the default pick.
// Rule (stated in the report): among presets whose median bytes per layer is <= BUDGET (keeps project and SVG files
// small), take the highest median COLOUR PSNR (RGB over pixels both masks call opaque); ties go to higher median IoU.
// Why colour PSNR and not the spec RGBA PSNR: the RGBA figure is dominated by alpha binarisation on soft edges
// (every preset lands at 18-20 dB medians), so it cannot rank presets. The spec-metric pick is reported alongside.
// If no preset fits the budget, the smallest-bytes preset is used.
const BUDGET = 20000;
const types = [...new Set(rows.map((x) => x.type))];
const perType = [];
const picks = [];
const choose = (cand, key) => {
  const within = cand.filter((c) => c.medianBytes <= BUDGET);
  const pool = within.length ? within : [cand.reduce((a, b) => (a.medianBytes <= b.medianBytes ? a : b))];
  return pool.reduce((a, b) => (b[key] > a[key] || (b[key] === a[key] && b.medianIou > a.medianIou) ? b : a));
};
for (const t of types) {
  const tRows = rows.filter((x) => x.type === t);
  const layers = [...new Set(tRows.map((x) => `${x.demo}/${x.layer}`))];
  const cand = PRESETS.map((p) => {
    const rs = tRows.filter((x) => x.preset === p);
    return {
      preset: p,
      layers: rs.length,
      medianBytes: median(rs.map((x) => x.bytes)),
      medianPaths: median(rs.map((x) => x.pathCount)),
      medianMs: r(median(rs.map((x) => x.msMed)), 1),
      medianPsnrDb: r(median(rs.map((x) => x.psnrDb))),
      medianColorPsnrDb: r(median(rs.map((x) => x.colorPsnrDb))),
      medianIou: r(median(rs.map((x) => x.iou)), 4),
    };
  });
  perType.push({ type: t, layers, candidates: cand });
  const pick = choose(cand, 'medianColorPsnrDb');
  const pickSpec = choose(cand, 'medianPsnrDb');
  const qualityOnly = cand.reduce((a, b) => (b.medianColorPsnrDb > a.medianColorPsnrDb ? b : a));
  picks.push({
    type: t, budgetBytes: BUDGET,
    pick: pick.preset, pickMedianColorPsnrDb: pick.medianColorPsnrDb, pickMedianIou: pick.medianIou, pickMedianBytes: pick.medianBytes, pickMedianPsnrDb: pick.medianPsnrDb,
    specPsnrPick: pickSpec.preset, specPsnrPickMedianPsnrDb: pickSpec.medianPsnrDb, specPsnrPickMedianBytes: pickSpec.medianBytes,
    qualityOnly: qualityOnly.preset, qualityOnlyMedianBytes: qualityOnly.medianBytes, qualityOnlyColorPsnrDb: qualityOnly.medianColorPsnrDb,
    layers,
  });
}

// Per-layer best (by RGBA PSNR, the spec metric) for reference.
const perLayer = [];
for (const k of new Set(rows.map((x) => `${x.demo}|${x.index}`))) {
  const rs = rows.filter((x) => `${x.demo}|${x.index}` === k);
  const [demo, idx] = k.split('|');
  perLayer.push({ demo, index: Number(idx), layer: rs[0].layer, type: rs[0].type, w: rs[0].w, h: rs[0].h,
    byPreset: PRESETS.map((p) => { const x = rs.find((y) => y.preset === p); return { preset: p, msMedian: r(x.msMed, 1), wallMedian: r(x.wallMed, 1), pathCount: x.pathCount, bytes: x.bytes, psnrDb: x.psnrDb, colorPsnrDb: x.colorPsnrDb, iou: x.iou, fpPx: x.fpPx, missPx: x.missPx }; }) });
}

const out = {
  generated: new Date().toISOString(),
  method: {
    harness: 'bench/harness.ts in headless Chrome (' + env.userAgent.split(' ').slice(-2).join(' ') + '), production build via bench/vite.bench.config.mjs',
    trace: 'vectorizeLayer() from src/vectorization/index.ts: real Web Worker + vendored VTracer WASM; traced at layer size (no downscale: all demo layers <= 2048 px)',
    timing: `ms = VectorData.ms (in-worker trace() call); wall = vectorizeLayer() end-to-end. Each layer/preset ran ${env.reps} times in one warm page; per-layer value = median of runs.`,
    quality: 'Traced markup rasterised through an <img> SVG at layer size, compared with the layer PNG (RGBA, unpremultiplied). psnrDb: 10*log10(255^2/MSE) over the 4 RGBA channels, over pixels with reference alpha > 0 (cap 100). colorPsnrDb: RGB only, over pixels that both masks call opaque (alpha >= 128), i.e. colour error without alpha error. iou: alpha masks at threshold 128. fpPx/missPx: pixels opaque in only one mask.',
    budgetRule: `Default pick = highest median colorPsnrDb among presets with median bytes <= ${BUDGET} per layer; ties broken by IoU. Spec-metric (psnrDb) pick and the unconstrained best are reported too.`,
  },
  env,
  records: rows.map(({ demoTitle, ...x }) => ({ ...x, demoTitle })),
  perPreset: byPreset,
  perDemo,
  perType,
  defaultPicks: picks,
  perLayer,
};
writeFileSync(DIR + 'vectorize.json', JSON.stringify(out, null, 2) + '\n');

// ---------------- markdown
const f = (x, d = 2) => (x === null || x === undefined ? 'n/a' : Number(x).toFixed(d));
const s = (o, d = 2) => `${f(o.median, d)} (${f(o.min, d)} / ${f(o.max, d)})`;
const L = [];
L.push('# VTracer vectorization benchmark (B4)', '');
L.push(`Headless Chrome ${env.userAgent.match(/HeadlessChrome\/([\d.]+)/)?.[1] ?? ''}, production bundle, real worker + WASM. ${rows.length} (layer, preset) records = ${env.demos.reduce((a, d) => a + d.layers, 0)} layers x ${PRESETS.length} presets, ${env.reps} timed runs each. Cold first call (worker start + WASM init, wall): ${f(env.coldFirstCall.wall, 1)} ms; warm repeat: ${f(env.secondCall.wall, 1)} ms.`, '');
L.push('Metrics: **psnrDb** = RGBA PSNR over pixels with reference alpha > 0 (spec metric); **colorPsnr** = RGB PSNR over pixels both masks call opaque (colour-only); **IoU** = alpha mask IoU at threshold 128. Cells are median (min / max) across the layers of that group.', '');
L.push('## Per preset (all 23 layers)', '');
L.push('| preset | ms (in-worker) | wall ms | paths | bytes | psnrDb | colorPsnr dB | IoU |', '|---|---|---|---|---|---|---|---|');
for (const p of byPreset) L.push(`| ${p.preset} | ${s(p.ms, 1)} | ${s(p.wallMs, 1)} | ${s(p.pathCount, 0)} | ${s(p.bytes, 0)} | ${s(p.psnrDb)} | ${s(p.colorPsnrDb)} | ${s(p.iou, 4)} |`);
L.push('', 'Totals over all 23 layers (sum of per-layer median ms; sum of bytes; sum of paths):', '');
L.push('| preset | total ms | total bytes | total paths |', '|---|---|---|---|');
for (const p of byPreset) L.push(`| ${p.preset} | ${f(p.totalMsMedian, 1)} | ${p.totalBytes} | ${p.totalPaths} |`);
L.push('', '## Per demo totals', '');
L.push('| demo | preset | layers | total ms | total bytes | total paths | median psnrDb | median colorPsnr | median IoU |', '|---|---|---|---|---|---|---|---|---|');
for (const d of perDemo) L.push(`| ${d.demo} | ${d.preset} | ${d.layers} | ${f(d.totalMsMedian, 1)} | ${d.totalBytes} | ${d.totalPaths} | ${f(d.medianPsnrDb)} | ${f(d.medianColorPsnrDb)} | ${f(d.medianIou, 4)} |`);
L.push('', '## Layer types and default preset', '');
L.push('| type | layers | preset | median bytes | median paths | median ms | median psnrDb | median colorPsnr | median IoU |', '|---|---|---|---|---|---|---|---|---|');
for (const t of perType) for (const c of t.candidates) L.push(`| ${t.type} | ${t.layers.length} | ${c.preset} | ${f(c.medianBytes, 0)} | ${f(c.medianPaths, 0)} | ${f(c.medianMs, 1)} | ${f(c.medianPsnrDb)} | ${f(c.medianColorPsnrDb)} | ${f(c.medianIou, 4)} |`);
L.push('', '| type | default pick (budget 20 KB, max median colour PSNR) | its median colour PSNR / IoU / bytes | spec-PSNR pick (budget 20 KB, max median RGBA psnrDb) | its median psnrDb / bytes | unconstrained best colour | its bytes |', '|---|---|---|---|---|---|---|');
for (const p of picks) L.push(`| ${p.type} | **${p.pick}** | ${f(p.pickMedianColorPsnrDb)} / ${f(p.pickMedianIou, 4)} / ${f(p.pickMedianBytes, 0)} | ${p.specPsnrPick} | ${f(p.specPsnrPickMedianPsnrDb)} / ${f(p.specPsnrPickMedianBytes, 0)} | ${p.qualityOnly} | ${f(p.qualityOnlyMedianBytes, 0)} |`);
L.push('', '## Per layer (ms = median of runs; psnrDb / colorPsnr / IoU / bytes)', '');
L.push('| demo | layer | type | ' + PRESETS.join(' | ') + ' |', '|---|---|---|' + PRESETS.map(() => '---').join('|') + '|');
for (const l of perLayer) L.push(`| ${l.demo} | ${l.layer} (${l.w}x${l.h}) | ${l.type} | ` + l.byPreset.map((p) => `${f(p.msMedian, 0)} ms; ${f(p.psnrDb)} / ${f(p.colorPsnrDb)} / ${f(p.iou, 3)} / ${p.bytes} B`).join(' | ') + ' |');
L.push('');
L.push('Generated by bench/summarize-vectorize.mjs from bench/results/vectorize.raw.jsonl (run by bench/run-vectorize.mjs).', '');
writeFileSync(DIR + 'vectorize.md', L.join('\n'));
console.log('picks:', JSON.stringify(picks.map((p) => [p.type, p.pick, p.specPsnrPick, p.qualityOnly])));
console.log('wrote vectorize.json + vectorize.md');
