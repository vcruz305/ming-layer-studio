// B4 vectorize benchmark: every layer of every bundled demo x every preset, through the real Web Worker + WASM in
// headless Chrome. Writes one JSON line per (demo, layer, preset) to bench/results/vectorize.raw.jsonl.
// Aggregation is in summarize-vectorize.mjs so classification can be decided from the raw data.
import { mkdirSync, writeFileSync, appendFileSync } from 'node:fs';
import { launch, openHarness } from './lib.mjs';

const REPS = Number(process.env.BENCH_REPS ?? 3);
const OUT = new URL('./results/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const RAW = OUT + 'vectorize.raw.jsonl';
writeFileSync(RAW, '');

const browser = await launch();
const t0 = Date.now();
try {
  const { page } = await openHarness(browser);
  const ua = await page.evaluate(() => navigator.userAgent);
  const demos = await page.evaluate(() => window.__bench.demos());
  const presets = await page.evaluate(() => window.__bench.presets());
  const cold = await page.evaluate(() => window.__bench.coldTrace('western-set', 0, 'logo'));
  const cold2 = await page.evaluate(() => window.__bench.coldTrace('western-set', 0, 'logo'));
  writeFileSync(OUT + 'vectorize.env.json', JSON.stringify({ userAgent: ua, reps: REPS, coldFirstCall: cold, secondCall: cold2, presets, demos: demos.map((d) => ({ id: d.id, w: d.w, h: d.h, layers: d.layers.length })) }, null, 2) + '\n');
  let n = 0;
  for (const d of demos) {
    for (const l of d.layers) {
      for (const preset of presets) {
        const r = await page.evaluate(([id, idx, p, reps]) => window.__bench.benchLayer(id, idx, p, reps), [d.id, l.idx, preset, REPS]);
        appendFileSync(RAW, JSON.stringify({ demoTitle: d.title, ...r, layerFile: l.file }) + '\n');
        n++;
        console.log(`${n} ${d.id} [${l.idx}] ${l.name} ${preset}: ms=${r.runs.map((x) => x.ms).join('/')} paths=${r.pathCount} bytes=${r.bytes} psnr=${r.psnrDb} iou=${r.iou}`);
      }
    }
  }
  console.log(`DONE ${n} records in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
} finally {
  await browser.close();
}
