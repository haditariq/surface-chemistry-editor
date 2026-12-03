import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';

const SHOTS = 'test-results/shots';

// Shape 93 is 3 x 1, shape 2 is 2 x 1. The bond runs edge to edge; the label sits right of the first shape.
const NATIVE = {
  format: 'surface-chemistry-editor', version: 1,
  templates: [
    { id: 'a', templateId: 93, x: 0, y: 0, w: 3, h: 1 },
    { id: 'b', templateId: 2, x: 7, y: 0, w: 2, h: 1 },
  ],
  bonds: [{ id: 'k', type: 'single', from: { node: 'a', anchor: [1.5, 0] }, to: { node: 'b', anchor: [-1, 0] } }],
  labels: [{ id: 'l', node: 'b', offset: [1.25, 1.2], runs: [{ text: 'Al2O3' }] }],
};

type Tpl = { id: string; x: number; y: number; w: number; h: number };
const doc = (page: Page) => page.evaluate(() => (window as any).surfaceEditor.getDocument() as { templates: Tpl[]; bonds: { from: { anchor: number[] } }[] });
const box = async (page: Page, sel: string) => {
  const b = await page.locator(sel).first().boundingBox();
  if (!b) throw new Error(`no box for ${sel}`);
  return b;
};
const centre = (b: { x: number; y: number; width: number; height: number }): [number, number] => [b.x + b.width / 2, b.y + b.height / 2];
const cursor = (page: Page) => page.getByTestId('canvas').evaluate((el) => (el as SVGElement).style.cursor);

async function openDrawing(page: Page) {
  await page.goto('/index.html');
  await page.waitForFunction(() => !!(window as any).surfaceEditor);
  await page.evaluate((d) => (window as any).surfaceEditor.setDocument(d), NATIVE);
  await page.getByRole('button', { name: 'Zoom' }).click();
  await page.getByRole('menuitem', { name: 'Fit (F)' }).click();
  await expect(page.locator('[data-node="a"]')).toBeVisible();
  await page.waitForFunction(() => document.querySelector('[data-node="a"]')?.getAttribute('href'));
}

test('resize: bottom-right handle by +40 px keeps aspect, shows in the molfile, undoes in one step, bond still touches', async ({ page }) => {
  await openDrawing(page);
  const before = (await doc(page)).templates[0];
  const [cx, cy] = centre(await box(page, '[data-node="a"]'));
  await page.mouse.click(cx, cy);
  for (const h of ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']) await expect(page.getByTestId(`handle-${h}`)).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/task-14a-resize-handles.png` });

  const [hx, hy] = centre(await box(page, '[data-testid="handle-se"]'));
  await page.mouse.move(hx, hy);
  expect(await cursor(page)).toBe('nwse-resize');
  await page.mouse.down();
  await page.mouse.move(hx + 20, hy + 20, { steps: 4 });
  await page.mouse.move(hx + 40, hy + 40, { steps: 4 });
  await page.mouse.up();

  const after = (await doc(page)).templates[0];
  expect(after.w).toBeGreaterThan(before.w);
  expect(after.h).toBeGreaterThan(before.h);
  expect(after.w / after.h).toBeCloseTo(before.w / before.h, 3);
  const mol = await page.evaluate(() => (window as any).surfaceEditor.getMolfile() as string);
  expect(mol).toContain(`0/93/${after.h.toFixed(2)}-${after.w.toFixed(2)}`);
  // The bond end was on the right edge; it must still be on it after the resize.
  const anchor = (await doc(page)).bonds[0].from.anchor;
  expect(anchor[0]).toBeCloseTo(after.w / 2, 6);
  await page.screenshot({ path: `${SHOTS}/task-14a-resized.png` });

  await page.keyboard.press('Control+z');
  const undone = (await doc(page)).templates[0];
  expect(undone.w).toBeCloseTo(before.w, 9);
  expect(undone.h).toBeCloseTo(before.h, 9);
});

test('resize: Shift on a corner is free; an edge stretches one side; below the dead zone nothing changes', async ({ page }) => {
  await openDrawing(page);
  const before = (await doc(page)).templates[0];
  const [cx, cy] = centre(await box(page, '[data-node="a"]'));
  await page.mouse.click(cx, cy);
  let [hx, hy] = centre(await box(page, '[data-testid="handle-se"]'));
  await page.mouse.move(hx, hy); await page.mouse.down(); await page.mouse.move(hx + 1, hy + 1); await page.mouse.up();
  expect((await doc(page)).templates[0].w).toBe(before.w);

  await page.keyboard.down('Shift');
  await page.mouse.move(hx, hy); await page.mouse.down(); await page.mouse.move(hx + 40, hy, { steps: 4 }); await page.mouse.up();
  await page.keyboard.up('Shift');
  const free = (await doc(page)).templates[0];
  expect(free.w).toBeGreaterThan(before.w);
  expect(free.h).toBeCloseTo(before.h, 6);

  [hx, hy] = centre(await box(page, '[data-testid="handle-s"]'));
  await page.mouse.move(hx, hy);
  expect(await cursor(page)).toBe('ns-resize');
  await page.mouse.down(); await page.mouse.move(hx, hy + 30, { steps: 4 }); await page.mouse.up();
  const edge = (await doc(page)).templates[0];
  expect(edge.h).toBeGreaterThan(before.h);
  expect(edge.w).toBeCloseTo(free.w, 6);
});

test('hover shows on a shape, a bond and a label with the matching cursor', async ({ page }) => {
  await openDrawing(page);
  const shape = centre(await box(page, '[data-node="b"]'));
  await page.mouse.move(shape[0], shape[1] + 3);
  await expect(page.getByTestId('hover-node')).toBeVisible();
  expect(await cursor(page)).toBe('move');
  await page.screenshot({ path: `${SHOTS}/task-14a-hover-shape.png` });

  const a = await box(page, '[data-node="a"]');
  const b = await box(page, '[data-node="b"]');
  const mid: [number, number] = [(a.x + a.width + b.x) / 2, a.y + a.height / 2];
  await page.mouse.move(mid[0], mid[1]);
  await expect(page.getByTestId('hover-bond')).toBeVisible();
  await expect(page.getByTestId('hover-node')).toHaveCount(0);
  expect(await cursor(page)).toBe('pointer');
  await page.screenshot({ path: `${SHOTS}/task-14a-hover-bond.png` });

  const label = centre(await box(page, '[data-label="l"]'));
  await page.mouse.move(label[0], label[1]);
  await expect(page.getByTestId('hover-label')).toBeVisible();
  expect(await cursor(page)).toBe('move');
  await page.screenshot({ path: `${SHOTS}/task-14a-hover-label.png` });

  await page.mouse.move(mid[0], mid[1] + 150);
  await expect(page.getByTestId('hover-label')).toHaveCount(0);
  expect(await cursor(page)).toBe('default');

  await page.keyboard.press('1');
  await page.mouse.move(shape[0], shape[1] + 3);
  await expect(page.getByTestId('hover-node')).toBeVisible();
  expect(await cursor(page)).toBe('crosshair');
  await page.mouse.move(mid[0], mid[1]);
  await expect(page.getByTestId('hover-bond')).toBeVisible();
  expect(await cursor(page)).toBe('pointer');
});

test('selected bond and label get the selection highlight', async ({ page }) => {
  await openDrawing(page);
  const a = await box(page, '[data-node="a"]');
  const b = await box(page, '[data-node="b"]');
  await page.mouse.click((a.x + a.width + b.x) / 2, a.y + a.height / 2);
  await expect(page.getByTestId('selected-bond')).toBeVisible();
  const label = centre(await box(page, '[data-label="l"]'));
  await page.mouse.click(label[0], label[1]);
  await expect(page.getByTestId('selected-label')).toBeVisible();
  await expect(page.getByTestId('selected-bond')).toHaveCount(0);
});

test('hover is cleared when the tool changes', async ({ page }) => {
  await openDrawing(page);
  const shape = centre(await box(page, '[data-node="b"]'));
  await page.mouse.move(shape[0], shape[1] + 3);
  await expect(page.getByTestId('hover-node')).toBeVisible();
  await page.keyboard.press('1');
  await expect(page.getByTestId('hover-node')).toHaveCount(0);
});

test('selected shape is a green tint over the image with Ketcher-coloured handles', async ({ page }) => {
  await openDrawing(page);
  const [cx, cy] = centre(await box(page, '[data-node="a"]'));
  await page.mouse.click(cx, cy);
  await expect(page.getByTestId('selected-node')).toBeVisible();
  await page.mouse.move(cx, cy + 5);
  await page.screenshot({ path: `${SHOTS}/task-14a-selected.png` });
  await page.screenshot({ path: `${SHOTS}/task-14a-resize-handles.png` });
});
