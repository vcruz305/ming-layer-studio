import { test, expect } from './support/fixtures';
import { gotoApp, control, DEMO_BUTTON, pickFirstDemo, layerRows } from './support/ui';

const VIEWPORT_W = 412;

/** Horizontal overflow: the document must not be wider than the viewport. */
async function overflowPx(page: import('@playwright/test').Page): Promise<number> {
  return page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - window.innerWidth));
}

/** Every visible panel (region or complementary landmark) must fit inside the viewport width. */
async function oversizedPanels(page: import('@playwright/test').Page): Promise<string[]> {
  const panels = page.getByRole('region').or(page.getByRole('complementary'));
  const n = await panels.count();
  const bad: string[] = [];
  for (let i = 0; i < n; i++) {
    const r = panels.nth(i);
    if (!(await r.isVisible())) continue;
    const b = await r.boundingBox();
    if (!b) continue;
    if (b.width > VIEWPORT_W + 1) bad.push(`${(await r.getAttribute('aria-label')) ?? '(unnamed)'} width=${Math.round(b.width)}`);
  }
  return bad;
}

test.describe('mobile (412x915 touch emulation)', () => {
  test('landing: no horizontal overflow and panels do not exceed the viewport', async ({ page }) => {
    await gotoApp(page);
    await page.waitForLoadState('networkidle');
    expect(await overflowPx(page), 'horizontal overflow px').toBe(0);
    expect(await oversizedPanels(page), 'panels wider than the viewport').toEqual([]);
  });

  test('after loading a demo there is still no horizontal overflow and panels fit', async ({ page }) => {
    await gotoApp(page);
    await control(page, DEMO_BUTTON).click();
    await pickFirstDemo(page);
    await expect(layerRows(page).first()).toBeAttached({ timeout: 30_000 });
    await page.waitForLoadState('networkidle');
    expect(await overflowPx(page), 'horizontal overflow px after demo').toBe(0);
    expect(await oversizedPanels(page), 'panels wider than the viewport after demo').toEqual([]);
  });

  test('narrow layout gives a way to collapse or reach the layers panel', async ({ page }) => {
    await gotoApp(page);
    await control(page, DEMO_BUTTON).click();
    await pickFirstDemo(page);
    await expect(layerRows(page).first()).toBeAttached({ timeout: 30_000 });
    // Either a disclosure/toggle exists, or the layers list is off-screen until opened.
    const toggles = page.getByRole('button', { name: /layers|panel|properties|menu|inspector/i });
    const collapsed = page.locator('[aria-expanded="false"]');
    const hasToggle = (await toggles.count()) > 0 || (await collapsed.count()) > 0;
    const visible = await layerRows(page).first().isVisible();
    expect(hasToggle || !visible, 'narrow layout offers a way to collapse/expand panels').toBe(true);
  });
});
