import { test, expect } from './support/fixtures';
import { gotoApp, control, DEMO_BUTTON, pickFirstDemo, layerRows, layersDrawerToggle, openLayersDrawer } from './support/ui';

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

  test('after loading a demo there is still no horizontal overflow and panels fit (drawers closed and open)', async ({ page }) => {
    await gotoApp(page);
    await control(page, DEMO_BUTTON).click();
    await pickFirstDemo(page);
    await expect(layersDrawerToggle(page)).toBeVisible({ timeout: 30_000 });
    await page.waitForLoadState('networkidle');
    expect(await overflowPx(page), 'horizontal overflow px after demo (drawers closed)').toBe(0);
    expect(await oversizedPanels(page), 'panels wider than the viewport after demo (drawers closed)').toEqual([]);

    await openLayersDrawer(page);
    await expect(layerRows(page).first()).toBeVisible({ timeout: 30_000 });
    expect(await overflowPx(page), 'horizontal overflow px with layers drawer open').toBe(0);
    expect(await oversizedPanels(page), 'panels wider than the viewport with layers drawer open').toEqual([]);
  });

  test('narrow layout: the layers panel is reached through a labelled disclosure toggle', async ({ page }) => {
    await gotoApp(page);
    await control(page, DEMO_BUTTON).click();
    await pickFirstDemo(page);

    // Closed by default: the toggle reports collapsed and the layers drawer is hidden.
    const toggle = layersDrawerToggle(page);
    await expect(toggle).toBeVisible({ timeout: 30_000 });
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByRole('complementary', { name: /layers and properties/i })).toBeHidden();

    // Opening it reveals the layers and reports expanded; the list is reachable by role.
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(layerRows(page).first()).toBeVisible();

    // Closing again collapses it.
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByRole('complementary', { name: /layers and properties/i })).toBeHidden();
  });
});
