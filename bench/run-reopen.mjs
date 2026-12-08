// B4 reopen check: each exported SVG is opened in a FRESH Chrome page (1) as an <img> and (2) as a top-level inline
// document (screenshot with transparent background at doc size). Both are compared with the flattened references.
import { cpSync, writeFileSync, readFileSync } from 'node:fs';
import { launch, openHarness, ORIGIN } from './lib.mjs';

const RES = new URL('./results/', import.meta.url).pathname;
const DIST = new URL('./dist/', import.meta.url).pathname;
// Served by the preview server from bench/dist: copy the release examples and references there (not into the repo).
cpSync(new URL('./examples/', import.meta.url).pathname, DIST + 'examples', { recursive: true });

const raw = JSON.parse(readFileSync(RES + 'export.raw.json', 'utf8'));
const MODES = ['raster', 'hybrid', 'vector'];
const results = [];
const browser = await launch();
try {
  for (const d of raw.demos) {
    for (const mode of MODES) {
      const svgUrl = `/examples/${d.id}/export-${mode}.svg`;
      const rec = { demo: d.id, mode, w: d.w, h: d.h, img: {}, inline: {}, console: [] };
      for (const refKind of ['flat-vectorized', 'flat-original']) {
        const refUrl = `/ref/${d.id}-${refKind}.png`;
        // (1) <img>, fresh page
        const h1 = await openHarness(browser, { viewport: { width: d.w, height: d.h } });
        rec.img[refKind] = await h1.page.evaluate(([s, r, w, h]) => window.__bench.compareSvgImg(s, r, w, h), [svgUrl, refUrl, d.w, d.h]);
        await h1.context.close();
        // (2) inline document, fresh page: open the SVG itself as the top-level document, screenshot it
        const ctx = await browser.newContext({ viewport: { width: d.w, height: d.h }, deviceScaleFactor: 1 });
        const page = await ctx.newPage();
        const bad = [];
        page.on('response', (r) => { if (r.status() >= 400) bad.push(`${r.status()} ${r.url()}`); });
        await page.goto(ORIGIN + svgUrl, { waitUntil: 'load' });
        const parsed = await page.evaluate(() => ({ root: document.documentElement.localName, ns: document.documentElement.namespaceURI, parseError: !!document.querySelector('parsererror') }));
        const png = await page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: d.w, height: d.h }, type: 'png' });
        await ctx.close();
        const h2 = await openHarness(browser, { viewport: { width: d.w, height: d.h } });
        rec.inline[refKind] = { ...(await h2.page.evaluate(([b64, r, w, h]) => window.__bench.compareShot(b64, r, w, h), [png.toString('base64'), refUrl, d.w, d.h])), parsed, httpErrors: bad, screenshotBytes: png.length };
        await h2.context.close();
      }
      results.push(rec);
      console.log(`${d.id} ${mode}: img psnr(vs vectorized)=${rec.img['flat-vectorized'].psnrDb} iou=${rec.img['flat-vectorized'].iou} | inline psnr=${rec.inline['flat-vectorized'].psnrDb} iou=${rec.inline['flat-vectorized'].iou} | vs original img=${rec.img['flat-original'].psnrDb} inline=${rec.inline['flat-original'].psnrDb} | parse=${JSON.stringify(rec.inline['flat-vectorized'].parsed)}`);
    }
  }
} finally {
  await browser.close();
}
writeFileSync(RES + 'reopen.json', JSON.stringify(results, null, 2) + '\n');
console.log('wrote reopen.json');
