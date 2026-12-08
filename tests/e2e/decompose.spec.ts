import fs from 'node:fs';
import path from 'node:path';
import { unzipSync, strFromU8 } from 'fflate';
import { test, expect, APP_ORIGIN } from './support/fixtures';
import {
  gotoApp, openConnectionWizard, fillConnection, runConnectionTest, control, openImageViaChooser,
  selectDecomposeMethod, layerRows, layerNames, bboxGroups, stage, exportSvgViaMenu,
} from './support/ui';
import { startBridge, bridgeAvailable, BRIDGE_URL, FAKE_API_KEY, BRIDGE_MISSING_MESSAGE, REPO_ROOT, type RunningBridge } from './support/bridge';

test.describe.configure({ mode: 'serial' });

const FIXTURE_COMPOSITE = path.join(REPO_ROOT, 'tests', 'fixtures', 'composite-flat-256.png');

let bridge: RunningBridge | undefined;
test.afterEach(async () => {
  await bridge?.stop();
  bridge = undefined;
});

/** Connects the wizard to the fake bridge. The bridge serves the layer model, so use one server for both. */
async function connectToFakeBridge(page: import('@playwright/test').Page) {
  await gotoApp(page);
  const dialog = await openConnectionWizard(page);
  await dialog.getByLabel(/use one server for both/i).check().catch(() => undefined);
  await fillConnection(dialog, { baseUrl: BRIDGE_URL, apiKey: FAKE_API_KEY, protocol: 'ming-bridge' });
  const status = await runConnectionTest(dialog);
  expect(status, `connection precondition: "${status}"`).toMatch(/^Connected/m);
  await page.keyboard.press('Escape').catch(() => undefined);
}

test.describe('decompose', () => {
  test('upload PNG -> decompose via fake bridge -> layers back-to-front, composite not a layer', async ({ page }, testInfo) => {
    test.skip(!bridgeAvailable(), BRIDGE_MISSING_MESSAGE);
    bridge = await startBridge({ apiKey: FAKE_API_KEY, allowOrigins: [APP_ORIGIN] });
    await connectToFakeBridge(page);

    await openImageViaChooser(page, FIXTURE_COMPOSITE);
    await selectDecomposeMethod(page, 'Auto');
    await control(page, /decompose into layers/i).click();

    // Layers arrive when the job finishes (LayerStack option rows).
    await expect.poll(async () => layerRows(page).count(), { timeout: 180_000, intervals: [500, 1000] }).toBeGreaterThanOrEqual(2);
    const panelTopToBottom = await layerNames(page);
    testInfo.annotations.push({ type: 'panel-order (top=front)', description: panelTopToBottom.join(' | ') });

    // The reconstructed composite must never be listed as a layer.
    for (const n of panelTopToBottom) expect(n, 'composite listed as a layer').not.toMatch(/composite|flattened|reconstruct/i);

    // Back-to-front: the ZIP manifest lists layers BACK-to-FRONT (index 0 = back); the panel shows FRONT first.
    const dir = testInfo.outputPath();
    fs.mkdirSync(dir, { recursive: true });
    const zipDl = page.waitForEvent('download');
    await control(page, /project (&|and) export|^export$/i).click();
    await control(page, /^zip bundle$/i).click();
    const dl = await zipDl;
    const zipPath = path.join(dir, dl.suggestedFilename() || 'bundle.zip');
    await dl.saveAs(zipPath);
    const entries = unzipSync(new Uint8Array(fs.readFileSync(zipPath)));
    const manifestKey = Object.keys(entries).find((k) => /(^|\/)manifest\.json$/.test(k));
    expect(manifestKey, 'zip contains manifest.json').toBeDefined();
    const manifest = JSON.parse(strFromU8(entries[manifestKey!]));
    const manifestNames: string[] = (manifest.layers ?? []).map((l: { name: string }) => l.name);
    expect(manifestNames.length, 'manifest lists the decomposed layers').toBe(panelTopToBottom.length);
    expect(panelTopToBottom).toEqual([...manifestNames].reverse());
    expect(manifestNames.some((n) => /composite/i.test(n)), 'composite absent from manifest layers').toBe(false);
  });

  test('bbox mode: drawn box is sent as normalized 0..999 integers in the Advanced prompt', async ({ page }) => {
    test.skip(!bridgeAvailable(), BRIDGE_MISSING_MESSAGE);
    bridge = await startBridge({ apiKey: FAKE_API_KEY, allowOrigins: [APP_ORIGIN] });
    await connectToFakeBridge(page);

    await openImageViaChooser(page, FIXTURE_COMPOSITE);
    await selectDecomposeMethod(page, 'Boxes');

    // Draw one box across the middle of the stage.
    const box = await stage(page).boundingBox();
    expect(box, 'stage has a bounding box').not.toBeNull();
    await page.mouse.move(box!.x + box!.width * 0.3, box!.y + box!.height * 0.3);
    await page.mouse.down();
    await page.mouse.move(box!.x + box!.width * 0.7, box!.y + box!.height * 0.7, { steps: 10 });
    await page.mouse.up();

    // Run extraction; the prompt is shown only after the first run, inside the Advanced disclosure.
    await control(page, /extract \d+ objects?/i).click();
    await expect.poll(async () => layerRows(page).count(), { timeout: 180_000 }).toBeGreaterThanOrEqual(1);
    const advanced = page.locator('details').filter({ hasText: 'Advanced: prompt sent to the model' }).first();
    await advanced.locator('summary').click();
    const prompt = await advanced.innerText();

    const groups = bboxGroups(prompt);
    expect(groups.length, `no [x1,y1,x2,y2] group in Advanced prompt:\n${prompt.slice(0, 500)}`).toBeGreaterThanOrEqual(1);
    for (const [x1n, y1n, x2n, y2n] of groups) {
      for (const v of [x1n, y1n, x2n, y2n]) expect(v, 'coordinate within 0..999').toBeLessThanOrEqual(999);
      expect(x1n, 'x1 < x2').toBeLessThan(x2n);
      expect(y1n, 'y1 < y2').toBeLessThan(y2n);
    }
  });
});
