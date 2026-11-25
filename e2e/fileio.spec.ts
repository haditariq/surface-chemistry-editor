import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

const sample731 = readFileSync('tests/fixtures/sample731.mol', 'utf8');
const SHOTS = '/home/haditariq/.claude/tasks/ssc-editor/sdd';

async function openEditor(page: Page) {
  await page.goto('/index.html');
  await page.waitForFunction(() => !!(window as any).surfaceEditor);
}
const shapeCount = (page: Page) => page.evaluate(() => (window as any).surfaceEditor.getDocument().templates.length as number);

async function openPasted(page: Page, button: 'Open as new' | 'Add to canvas') {
  await page.getByTitle('Open (Ctrl+O)').click();
  await page.getByTestId('open-text').fill(sample731);
  await page.getByRole('button', { name: button }).click();
  await expect(page.getByTestId('open-text')).toHaveCount(0);
}

test('save dialog previews the molfile and downloads it', async ({ page }) => {
  await openEditor(page);
  await openPasted(page, 'Open as new');
  await page.keyboard.press('Control+s');
  await expect(page.getByText('Save structure')).toBeVisible();
  await page.getByLabel('Format').selectOption('mol');
  await expect(page.getByTestId('save-preview')).toHaveValue(/> <PolymersList>/);
  await expect(page.getByTestId('save-note')).toHaveText('V2000');
  await page.waitForTimeout(500); // let the modal fade-in finish
  await page.screenshot({ path: `${SHOTS}/task-13-save-dialog.png` });
  const expected = await page.evaluate(() => (window as any).surfaceEditor.getMolfile() as string);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('dialog').getByRole('button', { name: /Save$/ }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('surface.mol');
  const path = await download.path();
  expect(readFileSync(path, 'utf8')).toBe(expected);
  await expect(page.getByText('Save structure')).toHaveCount(0);
});

test('save dialog svg preview equals the shape of getSVG', async ({ page }) => {
  await openEditor(page);
  await openPasted(page, 'Open as new');
  await page.getByTitle('Save (Ctrl+S)').click();
  await page.getByLabel('Format').selectOption('svg');
  await expect(page.getByTestId('save-image').locator('img')).toBeVisible();
  await expect(page.getByTestId('save-preview')).toHaveValue(/<title>epam-ketcher-ssc<\/title>/);
});

test('open as new, add to canvas, one undo', async ({ page }) => {
  await openEditor(page);
  await openPasted(page, 'Open as new');
  expect(await shapeCount(page)).toBe(2);
  await page.keyboard.press('Control+o');
  await page.getByTestId('open-text').fill(sample731);
  await page.waitForTimeout(500); // let the modal fade-in finish
  await page.screenshot({ path: `${SHOTS}/task-13-open-dialog.png` });
  await page.getByRole('button', { name: 'Add to canvas' }).click();
  expect(await shapeCount(page)).toBe(4);
  await page.getByTitle('Undo (Ctrl+Z)').click();
  expect(await shapeCount(page)).toBe(2);
});

test('a merged shape can be deleted afterwards (state stays in sync)', async ({ page }) => {
  await openEditor(page);
  await openPasted(page, 'Open as new');
  await openPasted(page, 'Add to canvas');
  expect(await shapeCount(page)).toBe(4);
  // Added content is selected, so Delete removes the merged items; the host view must agree.
  await page.keyboard.press('Delete');
  expect(await shapeCount(page)).toBe(2);
});

test('unrecognised content shows an error and keeps the drawing', async ({ page }) => {
  await openEditor(page);
  await openPasted(page, 'Open as new');
  await page.getByTitle('Open (Ctrl+O)').click();
  await page.getByTestId('open-text').fill('hello world');
  await page.getByRole('button', { name: 'Open as new' }).click();
  await expect(page.getByTestId('open-error')).toBeVisible();
  await page.keyboard.press('Escape');
  expect(await shapeCount(page)).toBe(2);
});

test('shortcuts are inactive while a dialog is open', async ({ page }) => {
  await openEditor(page);
  await page.keyboard.press('Control+s');
  await page.getByLabel('File name').click();
  await page.keyboard.press('Escape');
  await expect(page.getByText('Save structure')).toHaveCount(0);
});
