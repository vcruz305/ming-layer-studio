// B4 export validation: for each bundled demo, import via docFromDemo, vectorize the flat-vector and text layers with the
// benchmark's default picks, export SVG raster/hybrid/vector + ZIP + ORA + project round-trip in headless Chrome.
// Writes release examples to bench/examples/<demo>/ and references (not deliverables) to bench/dist/ref/.
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { launch, openHarness } from './lib.mjs';

const RES = new URL('./results/', import.meta.url).pathname;
const EX = new URL('./examples/', import.meta.url).pathname;
const REF = new URL('./dist/ref/', import.meta.url).pathname;
mkdirSync(RES, { recursive: true });
mkdirSync(REF, { recursive: true });

const picks = JSON.parse(readFileSync(RES + 'vectorize.json', 'utf8')).defaultPicks;
const pickFor = (type) => picks.find((p) => p.type === type)?.pick;
const typeOf = (demo, name) => {
  if (demo === 'retro-scene') return 'pixel-art';
  if (demo === 'western-set') return 'photo-gradient'; // all seven layers are photographic / painted
  if (demo === 'product-ad') return /text/i.test(name) ? 'text' : /accent/i.test(name) ? 'flat-vector' : 'photo-gradient';
  throw new Error(demo);
};
const VECTORIZE_TYPES = new Set(['flat-vector', 'text']);
// Release size budget (25 MB total for bench/examples): a ZIP above this is kept out of the repo and reported as skipped.
const ZIP_SHIP_LIMIT = 5 * 1024 * 1024;
const SKIPPED = '/root/.hermes/cache/scratch/b4/skipped/';

const browser = await launch();
const out = { demos: [] };
try {
  const { page } = await openHarness(browser);
  const demos = await page.evaluate(() => window.__bench.demos());
  for (const d of demos) {
    const plan = {};
    for (const l of d.layers) {
      const t = typeOf(d.id, l.name);
      if (VECTORIZE_TYPES.has(t)) plan[String(l.idx)] = pickFor(t);
    }
    const prep = await page.evaluate(([id, p]) => window.__bench.prepExportDoc(id, p), [d.id, plan]);
    const flatV = await page.evaluate((id) => window.__bench.flatRef(id), d.id);
    const flatO = await page.evaluate((id) => window.__bench.flatOriginal(id), d.id);
    mkdirSync(REF, { recursive: true });
    writeFileSync(REF + `${d.id}-flat-vectorized.png`, Buffer.from(flatV.b64, 'base64'));
    writeFileSync(REF + `${d.id}-flat-original.png`, Buffer.from(flatO.b64, 'base64'));

    const svgs = await page.evaluate((id) => window.__bench.svgExports(id), d.id);
    mkdirSync(EX + d.id, { recursive: true });
    const svgRecords = [];
    for (const s of svgs) {
      const file = EX + `${d.id}/export-${s.mode}.svg`;
      writeFileSync(file, s.svg);
      const { svg: _svg, ...rest } = s;
      svgRecords.push({ ...rest, file: `bench/examples/${d.id}/export-${s.mode}.svg`, fileBytes: readFileSync(file).length });
    }

    const arch = await page.evaluate((id) => window.__bench.archives(id), d.id);
    const zipShipped = arch.zipBytes <= ZIP_SHIP_LIMIT;
    mkdirSync(SKIPPED, { recursive: true });
    writeFileSync(zipShipped ? EX + `${d.id}/${d.id}.zip` : SKIPPED + `${d.id}.zip`, Buffer.from(arch.zipB64, 'base64'));
    writeFileSync(EX + `${d.id}/${d.id}.ora`, Buffer.from(arch.oraB64, 'base64'));
    writeFileSync(RES + `${d.id}.project-size.txt`, String(arch.projectBytes) + '\n');

    const rt = await page.evaluate((id) => window.__bench.roundTrip(id), d.id);

    out.demos.push({
      id: d.id,
      title: d.title,
      w: d.w,
      h: d.h,
      layerNames: prep.names,
      plan,
      vectorized: prep.vectorized,
      svgs: svgRecords,
      flatVectorizedRefBytes: flatV.bytes,
      flatOriginalRefBytes: flatO.bytes,
      zip: { file: zipShipped ? `bench/examples/${d.id}/${d.id}.zip` : null, scratchFile: zipShipped ? null : SKIPPED + `${d.id}.zip`, bytes: arch.zipBytes, shipped: zipShipped },
      ora: { file: `bench/examples/${d.id}/${d.id}.ora`, bytes: arch.oraBytes },
      projectBytes: arch.projectBytes,
      roundTrip: rt,
    });
    console.log(`${d.id}: zip shipped=${zipShipped}; vectorized ${prep.vectorized.length} layers; ` + svgRecords.map((s) => `${s.mode}=${s.fileBytes}B paths=${s.pathCount} img=${s.imageTags} ok=${s.validateOk}`).join('; ') + `; zip=${arch.zipBytes} ora=${arch.oraBytes} roundTrip=${rt.ok}`);
  }
  writeFileSync(RES + 'export.raw.json', JSON.stringify(out, null, 2) + '\n');
  console.log('wrote export.raw.json');
} finally {
  await browser.close();
}
