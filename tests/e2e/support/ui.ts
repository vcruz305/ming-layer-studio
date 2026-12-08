// UI selectors and interaction helpers for the e2e specs (owner A6).
// Aligned with the components as of A2's integration: Welcome.tsx, ConnectionWizard.tsx, LayerStack.tsx,
// DecomposePanel.tsx, ProjectMenu.tsx, ExportDialog.tsx, StatusBar.tsx, DemoPicker.tsx, ui.tsx (Notice/Segmented).
// If a selector drifts, fix it HERE, not in the specs.
import path from 'node:path';
import { expect, type Locator, type Page } from '@playwright/test';

export const APP_TITLE = /Ming Layer Studio/;
export const DEMO_BUTTON = /Try Demo\s*[—-]\s*No Setup Required/i;     // Welcome.tsx
export const WIZARD_OPEN = /connect your local ai/i;                    // TopBar / Welcome "Connect Your Local AI"
export const OPEN_IMAGE = /open image/i;                                // Welcome.tsx / ProjectMenu "Open image…"

/** Notice titles from ConnectionWizard STATUS_LABEL (role=alert for errors, role=status for ok). */
export const STATUS_TITLE = /Connected|Blocked by CORS|Local network access denied|Endpoint unreachable|Authentication failed|Timed out|Blocked as mixed content|Server returned an error|Unexpected response/;

/** Open the app root (respects baseURL, which may include /ming-layer-studio/). */
export async function gotoApp(page: Page): Promise<void> {
  await page.goto('./');
  await page.waitForLoadState('load');
}

/** A clickable control by accessible name: button, tab, radio, menuitem or link (first match). */
export function control(page: Page, name: RegExp | string): Locator {
  const nm = typeof name === 'string' ? new RegExp(escapeRe(name), 'i') : name;
  return page
    .getByRole('button', { name: nm })
    .or(page.getByRole('tab', { name: nm }))
    .or(page.getByRole('radio', { name: nm }))
    .or(page.getByRole('menuitem', { name: nm }))
    .or(page.getByRole('link', { name: nm }))
    .first();
}

export function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// ---- connection wizard (ConnectionWizard.tsx: Modal titled "Connect Your Local AI")
export async function openConnectionWizard(page: Page): Promise<Locator> {
  await control(page, WIZARD_OPEN).click();
  const dialog = page.getByRole('dialog', { name: /connect your local ai/i }).or(page.getByRole('dialog')).first();
  await expect(dialog).toBeVisible();
  return dialog;
}

export async function fillConnection(
  dialog: Locator,
  opts: { baseUrl: string; apiKey?: string; protocol?: 'vllm-omni' | 'openai-images' | 'ming-bridge' },
): Promise<void> {
  // When the two endpoint sections are shown (not "shared"), the design section is first.
  await dialog.getByLabel('Base URL').first().fill(opts.baseUrl);
  if (opts.apiKey !== undefined) {
    await dialog.getByLabel('API key').first().fill(opts.apiKey);
  }
  if (opts.protocol) {
    await dialog.getByLabel('Protocol').first().selectOption(opts.protocol);
  }
}

/** Clicks the first "Test connection" button and returns the Notice text (title + message). */
export async function runConnectionTest(dialog: Locator): Promise<string> {
  await dialog.getByRole('button', { name: /test connection/i }).first().click();
  const notice = dialog
    .locator('[role="alert"], [role="status"]')
    .filter({ hasText: STATUS_TITLE })
    .first();
  await expect(notice).toBeVisible({ timeout: 20_000 });
  return (await notice.innerText()).trim();
}

// ---- demos (DemoPicker.tsx: Modal "Try a demo", list aria-label "Demo projects")
export async function pickFirstDemo(page: Page): Promise<string> {
  const list = page.getByRole('list', { name: 'Demo projects' });
  await expect(list).toBeVisible({ timeout: 30_000 });
  const first = list.getByRole('button').first();
  const label = (await first.innerText()).trim();
  await first.click();
  return label;
}

// ---- layers (LayerStack.tsx: listbox "Layers, front-most first"; options aria-label "<name>, <mode>[, hidden]")
export function layerListbox(page: Page): Locator {
  return page.getByRole('listbox', { name: /layers/i }).first();
}

export function layerRows(page: Page): Locator {
  return layerListbox(page).getByRole('option');
}

export function layerRowByName(page: Page, name: string): Locator {
  return page.locator(`[role="option"][aria-label^="${name.replace(/["\\]/g, '\\$&')}, "]`).first();
}

/** Layer names in panel order (top row = FRONT). */
export async function layerNames(page: Page): Promise<string[]> {
  const rows = layerRows(page);
  const n = await rows.count();
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    const label = (await rows.nth(i).getAttribute('aria-label')) ?? '';
    out.push(label.split(',')[0].trim());
  }
  return out;
}

export function visibilityToggle(row: Locator): Locator {
  return row.getByRole('button', { name: /^(Hide|Show) / }).first();
}

/** Narrow (<900px) layouts keep the layers list in a drawer: its toggle is the TopBar "Open layers panel" button. */
export function layersDrawerToggle(page: Page): Locator {
  return page.getByRole('button', { name: /^(Open|Close) layers panel$/i });
}

/** Opens the layers drawer if it is closed (no-op on desktop, where the drawer is always shown). */
export async function openLayersDrawer(page: Page): Promise<void> {
  const toggle = layersDrawerToggle(page);
  if (!(await toggle.isVisible())) return;
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
}

// ---- stage (Workspace.tsx renders the document inside [data-stage])
export function stage(page: Page): Locator {
  return page.locator('[data-stage]').first();
}

/** Pixel snapshot of the stage; used to detect visual changes (visibility, drag, explode). */
export async function stageShot(page: Page): Promise<Uint8Array> {
  return stage(page).screenshot();
}

// ---- project & export menu (ProjectMenu.tsx: trigger "Project & export"; items are menuitems)
/** Opens Project & export, picks a menu item, downloads the SVG from ExportDialog. Returns the saved file path.
 * The dialog stays open after a download (by design), so it is closed again here: later steps would be
 * blocked by its backdrop otherwise. */
export async function exportSvgViaMenu(page: Page, menuLabel: string, dir: string): Promise<string> {
  await control(page, /project (&|and) export|^export$/i).click();
  await control(page, menuLabel).click();
  const dialog = page.getByRole('dialog').filter({ hasText: /export/i }).first();
  await expect(dialog).toBeVisible();
  const download = page.waitForEvent('download');
  await dialog.getByRole('button', { name: /download \.svg/i }).click();
  const dl = await download;
  const file = path.join(dir, dl.suggestedFilename() || 'export.svg');
  await dl.saveAs(file);
  await dialog.getByRole('button', { name: /^close$/i }).first().click();
  await expect(dialog).toBeHidden();
  return file;
}

/** Opens the Decompose tool tab and selects a sub-mode from the "Decomposition method" radiogroup. */
export async function selectDecomposeMethod(page: Page, label: 'Auto' | 'Semantic' | 'Rig' | 'Boxes'): Promise<void> {
  await control(page, /^decompose$/i).click();
  await page.getByRole('radiogroup', { name: 'Decomposition method' }).getByRole('radio', { name: new RegExp(`^${label}$`, 'i') }).click();
}

/** Every integer group of the form [a, b, c, d] found in text. */
export function bboxGroups(text: string): number[][] {
  const groups: number[][] = [];
  const re = /[[(]\s*(\d{1,4})\s*[,\s]\s*(\d{1,4})\s*[,\s]\s*(\d{1,4})\s*[,\s]\s*(\d{1,4})\s*[\])]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) groups.push([m[1], m[2], m[3], m[4]].map(Number));
  return groups;
}

/** Upload via "Open image…" (actions.ts pickFile creates a transient <input type=file>, so use the file chooser). */
export async function openImageViaChooser(page: Page, file: string): Promise<void> {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), control(page, OPEN_IMAGE).click()]);
  await chooser.setFiles(file);
}
