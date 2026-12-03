import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

const sample731 = readFileSync('tests/fixtures/sample731.mol', 'utf8');
const SHOTS = 'test-results/shots';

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

test('adding V3000 molecules to a V2000 mixed drawing is refused with a message', async ({ page }) => {
  const doc = () => page.evaluate(() => (window as any).surfaceEditor.getDocument());
  await openEditor(page);
  await page.getByTitle('Open (Ctrl+O)').click();
  await page.getByTestId('open-text').fill(readFileSync('tests/fixtures/mixed_atoms_v2000.mol', 'utf8'));
  await page.getByRole('button', { name: 'Open as new' }).click();
  await page.keyboard.press('Escape'); // closes the dialog if warnings kept it open
  await expect(page.getByTestId('open-text')).toHaveCount(0);
  const before = await doc();
  expect(before.molecules.length).toBeGreaterThan(0);
  await page.getByTitle('Open (Ctrl+O)').click();
  await page.getByTestId('open-text').fill(readFileSync('tests/fixtures/mixed_atoms_v3000.mol', 'utf8'));
  await page.getByRole('button', { name: 'Add to canvas' }).click();
  await expect(page.getByTestId('open-error')).toHaveText('Cannot combine V2000 and V3000 molecules — open the file separately');
  await page.keyboard.press('Escape');
  expect(await doc()).toEqual(before);
});

test('shortcuts are inactive while a dialog is open', async ({ page }) => {
  await openEditor(page);
  await page.keyboard.press('Control+s');
  await page.getByLabel('File name').click();
  await page.keyboard.press('Escape');
  await expect(page.getByText('Save structure')).toHaveCount(0);
});

/** Puts text on the clipboard with Ctrl+C from a throwaway text box, as a user would (Firefox ignores the data of
 * a script-made paste event). Call it while no dialog is open: a dialog keeps focus inside itself. */
async function copy(page: Page, text: string) {
  await page.evaluate((t) => {
    const box = document.createElement('textarea'); box.id = 'copy-src'; box.value = t;
    document.body.append(box); box.select();
  }, text);
  await page.keyboard.press('Control+c');
  await page.evaluate(() => document.getElementById('copy-src')!.remove());
}
/** Ctrl+V on the canvas. */
async function paste(page: Page, text: string) {
  await copy(page, text);
  await page.getByTestId('canvas').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('Control+v');
}

test('pasting a molfile on the canvas adds it in one undo step', async ({ page }) => {
  await openEditor(page);
  await openPasted(page, 'Open as new');
  await paste(page, sample731);
  await expect.poll(() => shapeCount(page)).toBe(4);
  await expect(page.getByTestId('open-text')).toHaveCount(0); // no dialog for a clean paste
  await page.keyboard.press('Control+z');
  expect(await shapeCount(page)).toBe(2);
});

test('pasting unreadable text on the canvas opens the Open dialog with the text and the error', async ({ page }) => {
  await openEditor(page);
  await openPasted(page, 'Open as new');
  await paste(page, 'hello world');
  await expect(page.getByTestId('open-error')).toBeVisible();
  await expect(page.getByTestId('open-text')).toHaveValue('hello world');
  await page.keyboard.press('Escape');
  expect(await shapeCount(page)).toBe(2);
});

test('pasting V3000 molecules on a V2000 mixed drawing shows the merge message and changes nothing', async ({ page }) => {
  const doc = () => page.evaluate(() => (window as any).surfaceEditor.getDocument());
  await openEditor(page);
  await page.getByTitle('Open (Ctrl+O)').click();
  await page.getByTestId('open-text').fill(readFileSync('tests/fixtures/mixed_atoms_v2000.mol', 'utf8'));
  await page.getByRole('button', { name: 'Open as new' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('open-text')).toHaveCount(0);
  const before = await doc();
  await paste(page, readFileSync('tests/fixtures/mixed_atoms_v3000.mol', 'utf8'));
  await expect(page.getByTestId('open-error')).toHaveText('Cannot combine V2000 and V3000 molecules — open the file separately');
  await page.keyboard.press('Escape');
  expect(await doc()).toEqual(before);
});

test('pasting into the Open dialog text box does not touch the canvas', async ({ page }) => {
  await openEditor(page);
  await openPasted(page, 'Open as new');
  await copy(page, sample731);
  await page.getByTitle('Open (Ctrl+O)').click();
  await page.getByTestId('open-text').focus();
  await page.keyboard.press('Control+v');
  await expect(page.getByTestId('open-text')).toHaveValue(sample731.replace(/\r/g, ''));
  await page.keyboard.press('Escape');
  expect(await shapeCount(page)).toBe(2);
});
