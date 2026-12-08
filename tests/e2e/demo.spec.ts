import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { test, expect } from './support/fixtures';
import {
  gotoApp, control, DEMO_BUTTON, pickFirstDemo, layerRows, layerRowByName, layerNames, visibilityToggle,
  stage, stageShot, exportSvgViaMenu, escapeRe,
} from './support/ui';
import { svgSafetyReportInPage, type SvgReport } from './support/svg';

/** Assertions every exported SVG must satisfy, in any mode. */
function expectSafe(r: SvgReport, label: string) {
  expect(r.parseError, `${label}: parses as SVG`).toBeNull();
  expect(r.events, `${label}: no on* event handlers`).toEqual([]);
  expect(r.dangerousUrls, `${label}: no javascript:/data:text/html URLs`).toEqual([]);
  expect(r.externalRefs, `${label}: no external references`).toEqual([]);
  expect(r.styleProblems, `${label}: no @import / url(http) / expression() in CSS`).toEqual([]);
  expect(r.disallowedElements, `${label}: no script/foreignObject/iframe/embed/object/animation`).toEqual([]);
  expect(r.hasDoctype, `${label}: no DOCTYPE`).toBe(false);
  expect(r.hasEntityDecl, `${label}: no ENTITY declarations`).toBe(false);
}

test.describe('demo flow', () => {
  test('demo -> layers -> visibility/drag/explode -> vectorize -> export hybrid + full vector -> reopen', async ({ page, net }, testInfo) => {
    const outDir = testInfo.outputPath();
    fs.mkdirSync(outDir, { recursive: true });

    await gotoApp(page);
    await control(page, DEMO_BUTTON).click();
    const demoLabel = await pickFirstDemo(page);
    testInfo.annotations.push({ type: 'demo', description: demoLabel });

    // Layers listed (LayerStack listbox).
    await expect(layerRows(page).first()).toBeVisible({ timeout: 30_000 });
    const names = await layerNames(page);
    expect(names.length, 'demo lists at least 2 layers').toBeGreaterThanOrEqual(2);

    // Hide the first layer: the stage pixels must change.
    const before = await stageShot(page);
    const firstRow = layerRows(page).first();
    await visibilityToggle(firstRow).click();
    await expect.poll(async () => Buffer.compare(await stageShot(page), before) !== 0, { timeout: 5_000 }).toBe(true);
    await expect(layerRows(page).first()).toHaveAttribute('aria-label', /hidden/);

    // Drag: select the layer, then drag across the stage centre.
    await firstRow.click();
    const afterToggle = await stageShot(page);
    const box = await stage(page).boundingBox();
    expect(box, 'stage has a bounding box').not.toBeNull();
    const cx = box!.x + box!.width / 2;
    const cy = box!.y + box!.height / 2;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx + 80, cy + 50, { steps: 12 });
    await page.mouse.up();
    await expect.poll(async () => Buffer.compare(await stageShot(page), afterToggle) !== 0, { timeout: 5_000 }).toBe(true);

    // Explode: the "Explode amount" slider to max must change the stage.
    const beforeExplode = await stageShot(page);
    const slider = page.getByRole('slider', { name: 'Explode amount' });
    await slider.focus();
    await page.keyboard.press('End');
    await expect.poll(async () => Buffer.compare(await stageShot(page), beforeExplode) !== 0, { timeout: 5_000 }).toBe(true);
    await page.keyboard.press('Home'); // back to assembled for the rest of the flow

    // Vectorize the first layer (Vectorize tool tab, then "Vectorize <name>").
    await firstRow.click();
    await page.getByRole('tab', { name: /^vectorize$/i }).click();
    await page.getByRole('button', { name: new RegExp(`^Vectorize ${escapeRe(names[0])}`) }).click();
    await expect(layerRowByName(page, names[0])).toHaveAttribute('aria-label', /, vector/, { timeout: 90_000 });

    // Hybrid SVG: raster layers allowed as data:image PNG <image>, still no scripts or external refs.
    const hybridPath = await exportSvgViaMenu(page, 'Hybrid SVG', outDir);
    const hybridText = fs.readFileSync(hybridPath, 'utf8');
    const hybridReport = await page.evaluate(svgSafetyReportInPage, hybridText);
    expectSafe(hybridReport, 'hybrid');

    // Full vector SVG: zero <image>, no data: payloads anywhere.
    const vecPath = await exportSvgViaMenu(page, 'Full vector SVG', outDir);
    const vecText = fs.readFileSync(vecPath, 'utf8');
    const vecReport = await page.evaluate(svgSafetyReportInPage, vecText);
    expectSafe(vecReport, 'full vector');
    expect(vecReport.images, 'full vector: zero <image> elements').toBe(0);
    expect(vecReport.hasDataString, 'full vector: no data: payloads').toBe(false);
    expect(vecReport.paths, 'full vector: at least one traced <path>').toBeGreaterThan(0);

    // Reopen the exported vector SVG in a fresh page (same context => same network guard).
    const fresh = await page.context().newPage();
    await fresh.goto(pathToFileURL(vecPath).href);
    const reopened = await fresh.evaluate(() => {
      const p = document.querySelector('path') as SVGGraphicsElement | null;
      const b = p && p.getBBox ? p.getBBox() : null;
      return {
        svgs: document.querySelectorAll('svg').length,
        paths: document.querySelectorAll('path').length,
        bbox: b ? { w: b.width, h: b.height } : null,
      };
    });
    expect(reopened.svgs, 'reopened file renders an <svg>').toBeGreaterThan(0);
    expect(reopened.paths, 'reopened file keeps the traced paths').toBe(vecReport.paths);
    expect(reopened.bbox && reopened.bbox.w > 0 && reopened.bbox.h > 0, 'reopened path has non-empty geometry').toBe(true);
    await fresh.close();

    // Hybrid also reopens.
    const fresh2 = await page.context().newPage();
    await fresh2.goto(pathToFileURL(hybridPath).href);
    await expect(fresh2.locator('svg').first()).toBeAttached();
    await fresh2.close();

    expect(net.external, 'no external network during demo flow').toEqual([]);
  });
});
