import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

const SHOTS = 'test-results/shots';
const sample731 = readFileSync('tests/fixtures/sample731.mol', 'utf8');

const NATIVE = {
  format: 'surface-chemistry-editor', version: 1,
  templates: [
    { id: 'a', templateId: 93, x: 0, y: 0, w: 3, h: 1 },
    { id: 'b', templateId: 2, x: 7, y: 0, w: 2, h: 1 },
  ],
  bonds: [{ id: 'k', type: 'single', from: { node: 'a', anchor: [1.5, 0] }, to: { node: 'b', anchor: [-1, 0] } }],
  labels: [{ id: 'l', node: 'b', offset: [1.25, 1.2], runs: [{ text: 'Al2O3' }] }],
};

type Doc = { templates: { id: string; x: number; y: number; w: number; h: number }[]; bonds: { type: string }[]; labels: { node: string; runs: { text: string }[] }[] };
const doc = (page: Page) => page.evaluate(() => (window as any).surfaceEditor.getDocument() as Doc);
const box = async (page: Page, sel: string) => {
  const b = await page.locator(sel).first().boundingBox();
  if (!b) throw new Error(`no box for ${sel}`);
  return b;
};
const centre = (b: { x: number; y: number; width: number; height: number }): [number, number] => [b.x + b.width / 2, b.y + b.height / 2];
const hint = (page: Page) => page.getByTestId('hint-text').innerText();
const hintBar = (page: Page) => page.getByTestId('hint-text');
const cursor = (page: Page) => page.getByTestId('canvas').evaluate((el) => (el as SVGElement).style.cursor);

async function start(page: Page) {
  await page.goto('/index.html');
  await page.waitForFunction(() => !!(window as any).surfaceEditor);
  await expect(page.locator('[data-testid^="thumb-"]').first()).toBeVisible();
}
async function load(page: Page, how: 'native' | 'sample') {
  if (how === 'native') await page.evaluate((d) => (window as any).surfaceEditor.setDocument(d), NATIVE);
  else await page.evaluate((m) => (window as any).surfaceEditor.setMolecule(m), sample731);
  await fit(page);
  await expect(page.locator('[data-node]').first()).toBeVisible();
  await page.waitForFunction(() => [...document.querySelectorAll('[data-node]')].every((n) => n.getAttribute('href')));
}
const firstThumb = (page: Page) => page.locator('[data-testid^="thumb-"]').first();

test('layout with sample731, and the empty state', async ({ page }) => {
  await start(page);
  expect(await hint(page)).toBe('Drag a shape from the left panel onto the canvas, or click it to add.');
  await expect(page.getByTestId('empty-placeholder')).toHaveText('Drag shapes here');
  await page.screenshot({ path: `${SHOTS}/task-14b-empty.png` });
  await load(page, 'sample');
  await expect(page.getByTestId('empty-placeholder')).toHaveCount(0);
  expect(await page.getByTestId('zoom-percent').innerText()).toMatch(/^\d+%$/);
  await page.mouse.move(600, 500);
  await page.screenshot({ path: `${SHOTS}/task-14b-layout.png` });
});

test('dragging a thumbnail onto the canvas centres the shape on the drop point', async ({ page }) => {
  await start(page);
  const [tx, ty] = centre(await box(page, '[data-testid^="thumb-"]'));
  await page.mouse.move(tx, ty);
  await page.mouse.down();
  await page.mouse.move(300, 250, { steps: 6 });
  await expect(page.getByTestId('drag-ghost')).toBeVisible();
  await page.mouse.move(400, 300, { steps: 6 });
  await page.screenshot({ path: `${SHOTS}/task-14b-panel-drag.png` });
  await page.mouse.up();
  await expect(page.locator('[data-node]')).toHaveCount(1);
  const [cx, cy] = centre(await box(page, '[data-node]'));
  expect(Math.abs(cx - 400)).toBeLessThanOrEqual(2);
  expect(Math.abs(cy - 300)).toBeLessThanOrEqual(2);
  await expect(page.getByTestId('selected-node')).toBeVisible();
});

test('releasing a drag outside the canvas places nothing; Esc cancels', async ({ page }) => {
  await start(page);
  const [tx, ty] = centre(await box(page, '[data-testid^="thumb-"]'));
  await page.mouse.move(tx, ty); await page.mouse.down(); await page.mouse.move(tx + 20, ty + 5, { steps: 3 });
  await page.mouse.up();
  await expect(page.locator('[data-node]')).toHaveCount(0);
  await page.mouse.move(tx, ty); await page.mouse.down(); await page.mouse.move(400, 300, { steps: 4 });
  await page.keyboard.press('Escape'); await page.mouse.up();
  await expect(page.locator('[data-node]')).toHaveCount(0);
});

test('clicking a thumbnail twice adds two shapes that do not overlap', async ({ page }) => {
  await start(page);
  await firstThumb(page).click();
  await firstThumb(page).click();
  await expect(page.locator('[data-node]')).toHaveCount(2);
  const d = await doc(page);
  const [a, b] = d.templates;
  // Shapes that touch edge to edge do not overlap; the epsilon absorbs float error in the stepped placement.
  const EPS = 1e-9;
  const overlap = Math.abs(a.x - b.x) < (a.w + b.w) / 2 - EPS && Math.abs(a.y - b.y) < (a.h + b.h) / 2 - EPS;
  expect(overlap).toBe(false);
  await page.keyboard.press('Control+z');
  await expect(page.locator('[data-node]')).toHaveCount(1);
});

test('panel filter, collapse and remembered state', async ({ page }) => {
  await start(page);
  const all = await page.locator('[data-testid^="thumb-"]').count();
  await page.getByTestId('panel-filter').fill('zzzzqq');
  await expect(page.locator('[data-testid^="thumb-"]')).toHaveCount(0);
  await page.getByTestId('panel-filter').fill('');
  expect(await page.locator('[data-testid^="thumb-"]').count()).toBe(all);
  // typing in the filter must not trigger tool shortcuts
  await page.getByTestId('panel-filter').fill('bt');
  expect(await hint(page)).not.toContain('Bond');
  await page.getByTestId('panel-filter').fill('');
  await page.getByTestId('panel-toggle').click();
  await expect(page.locator('[data-testid^="thumb-"]')).toHaveCount(0);
  await page.screenshot({ path: `${SHOTS}/task-14b-panel-collapsed.png` });
  await page.reload();
  await page.waitForFunction(() => !!(window as any).surfaceEditor);
  await expect(page.getByTestId('panel-toggle')).toHaveAttribute('title', 'Show shapes');
  await page.getByTestId('panel-toggle').click();
  await expect(firstThumb(page)).toBeVisible();
});

test('right-click a shape, Delete removes it and one Ctrl+Z restores it', async ({ page }) => {
  await start(page);
  await load(page, 'native');
  const [cx, cy] = centre(await box(page, '[data-node="a"]'));
  await page.mouse.click(cx, cy, { button: 'right' });
  await expect(page.getByTestId('context-menu')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/task-14b-menu-shape.png` });
  await page.getByTestId('menu-delete').click();
  expect((await doc(page)).templates.map((t) => t.id)).toEqual(['b']);
  await page.keyboard.press('Control+z');
  expect((await doc(page)).templates).toHaveLength(2);
  expect((await doc(page)).bonds).toHaveLength(1);
});

test('right-click shape menu: Reset size and Edit label', async ({ page }) => {
  await start(page);
  await load(page, 'native');
  const before = (await doc(page)).templates[0];
  await page.evaluate((d) => (window as any).surfaceEditor.setDocument({ ...d, templates: [{ ...d.templates[0], w: 6, h: 2 }, d.templates[1]] }), NATIVE);
  const [cx, cy] = centre(await box(page, '[data-node="a"]'));
  await page.mouse.click(cx, cy, { button: 'right' });
  await page.getByTestId('menu-resetSize').click();
  const after = (await doc(page)).templates[0];
  expect([after.w, after.h]).toEqual([before.w, before.h]);
  await page.mouse.click(cx, cy, { button: 'right' });
  await page.getByTestId('menu-editLabel').click();
  await expect(page.getByTestId('label-editor')).toBeVisible();
  expect(await hint(page)).toBe('Enter to save · Esc to cancel · Ctrl+B/I/U · Ctrl+, sub · Ctrl+. sup');
});

test('right-click a bond, Double sets the type; Esc closes the menu without changing the tool', async ({ page }) => {
  await start(page);
  await load(page, 'native');
  const a = await box(page, '[data-node="a"]');
  const b = await box(page, '[data-node="b"]');
  const mid: [number, number] = [(a.x + a.width + b.x) / 2, a.y + a.height / 2];
  await page.keyboard.press('b');
  await page.mouse.click(mid[0], mid[1], { button: 'right' });
  await expect(page.getByTestId('menu-bond:double')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/task-14b-menu-bond.png` });
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('context-menu')).toHaveCount(0);
  expect(await hint(page)).toContain('Bond (Single Bond)');
  await page.mouse.click(mid[0], mid[1], { button: 'right' });
  await page.getByTestId('menu-bond:double').click();
  expect((await doc(page)).bonds[0].type).toBe('double');
  await page.keyboard.press('Control+z');
  expect((await doc(page)).bonds[0].type).toBe('single');
});

test('empty-canvas menu: Select all; Ctrl+A; global shortcuts are off while the menu is open', async ({ page }) => {
  await start(page);
  await load(page, 'native');
  await page.mouse.click(700, 600, { button: 'right' });
  await page.getByTestId('menu-selectAll').click();
  await expect(page.getByTestId('selected-node')).toHaveCount(2);
  await page.mouse.click(700, 600);
  await expect(page.getByTestId('selected-node')).toHaveCount(0);
  await page.keyboard.press('Control+a');
  await expect(page.getByTestId('selected-node')).toHaveCount(2);
  await page.mouse.click(700, 600, { button: 'right' });
  await page.keyboard.press('b');
  expect(await hint(page)).not.toContain('Bond');
});

test('hint bar follows the tool: B for bond, T for text, Esc back', async ({ page }) => {
  await start(page);
  await load(page, 'native');
  const select = await hint(page);
  expect(select).toContain('Right-click for more');
  await page.keyboard.press('b');
  await expect(hintBar(page)).toHaveText('Bond (Single Bond): drag between shapes, or from a shape to an atom · Click a bond to change its type · Esc to finish');
  await page.keyboard.press('2');
  await expect(hintBar(page)).toContainText('Bond (Double Bond)');
  await page.keyboard.press('Escape');
  await expect(hintBar(page)).toHaveText(select);
  await page.keyboard.press('t');
  await expect(hintBar(page)).toHaveText('Text: click a shape to add or edit its label · Esc to finish');
  await page.mouse.click(700, 600);
  await expect(hintBar(page)).toHaveText('Labels belong to a shape — click a shape to label it');
  await page.keyboard.press('Escape');
  const [cx, cy] = centre(await box(page, '[data-node="a"]'));
  await page.mouse.move(cx, cy);
  await expect(hintBar(page)).toHaveText('Drag to move · Double-click to edit label · Alt+double-click to replace');
});

test('hint while dragging a bond', async ({ page }) => {
  await start(page);
  await load(page, 'native');
  await page.keyboard.press('b');
  const [ax, ay] = centre(await box(page, '[data-node="a"]'));
  await page.mouse.move(ax, ay); await page.mouse.down(); await page.mouse.move(ax + 60, ay + 40, { steps: 4 });
  await expect(hintBar(page)).toHaveText('Release over a shape or an atom to connect');
  await page.mouse.up();
});

// A collapsed space has no characters, so the browser would ignore its dy and shift the text after it.
test('a sub or sup run of spaces does not shift the label text after it', async ({ page }) => {
  await start(page);
  const cases = [
    [{ text: 'a ' }, { text: '  ', sub: true }, { text: 'b' }],
    [{ text: 'a ' }, { text: '  ', sup: true }, { text: 'b' }],
    [{ text: ' ', sub: true }, { text: 'b' }],
    [{ text: 'a' }, { text: '2 ', sub: true }, { text: ' ' }, { text: 'x', sup: true }, { text: 'b' }],
  ];
  for (const [i, runs] of cases.entries()) {
    const id = `spaces-${i}`; // a new id per case, so the previous case's label cannot be measured
    await page.evaluate((d) => (window as any).surfaceEditor.setDocument(d), { ...NATIVE, labels: [{ ...NATIVE.labels[0], id, runs }] });
    const text = page.locator(`[data-label="${id}"]`);
    await expect(text.locator('tspan')).toHaveCount(runs.length);
    const shift = await text.evaluate((el) => {
      const t = el as unknown as SVGTextElement;
      return t.getStartPositionOfChar(t.getNumberOfChars() - 1).y - Number(t.getAttribute('y'));
    });
    expect(Math.abs(shift), JSON.stringify(runs)).toBeLessThan(0.05);
  }
});

test('text tool: click the lower shape of sample731, type X, Enter -> label X, tool still Text', async ({ page }) => {
  await start(page);
  await load(page, 'sample');
  const d = await doc(page);
  const lower = d.templates.reduce((m, t) => (t.y < m.y ? t : m));
  await page.keyboard.press('t');
  const [cx, cy] = centre(await box(page, `[data-node="${lower.id}"]`));
  await page.mouse.move(cx, cy);
  expect(await cursor(page)).toBe('text');
  await page.mouse.click(cx, cy);
  await expect(page.getByTestId('label-editor')).toBeVisible();
  await page.keyboard.type('X');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('label-editor')).toHaveCount(0);
  const after = await doc(page);
  expect(after.labels.find((l) => l.node === lower.id)!.runs.map((r) => r.text).join('')).toBe('X');
  expect(await hint(page)).toBe('Text: click a shape to add or edit its label · Esc to finish');
  await expect(page.getByRole('button', { name: /Text/ })).toHaveClass(/active/);
  // clicking another shape edits that one directly
  const upper = d.templates.find((t) => t.id !== lower.id)!;
  const [ux, uy] = centre(await box(page, `[data-node="${upper.id}"]`));
  await page.mouse.click(ux, uy);
  await expect(page.getByTestId('label-editor')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('label-editor')).toHaveCount(0);
  expect(await hint(page)).toContain('Text:');
});

test('label editor commits when focus leaves it (Tab)', async ({ page }) => {
  await start(page);
  await load(page, 'native');
  const [cx, cy] = centre(await box(page, '[data-node="a"]'));
  await page.mouse.dblclick(cx, cy);
  await expect(page.getByTestId('label-editor')).toBeVisible();
  await page.keyboard.type('Zn');
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('label-editor')).toHaveCount(0);
  expect((await doc(page)).labels.find((l) => l.node === 'a')!.runs.map((r) => r.text).join('')).toBe('Zn');
});

test('shift-click toggles a selected shape off; shift + rubber band adds', async ({ page }) => {
  await start(page);
  await load(page, 'native');
  const a = centre(await box(page, '[data-node="a"]'));
  const b = centre(await box(page, '[data-node="b"]'));
  await page.mouse.click(a[0], a[1]);
  await page.keyboard.down('Shift');
  await page.mouse.click(b[0], b[1]);
  await expect(page.getByTestId('selected-node')).toHaveCount(2);
  await page.mouse.click(b[0], b[1]);
  await expect(page.getByTestId('selected-node')).toHaveCount(1);
  await page.keyboard.up('Shift');
  // undo keeps what still exists
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Delete');
  await page.keyboard.press('Control+z');
  expect((await doc(page)).templates).toHaveLength(2);
});

test('hover and selection colours', async ({ page }) => {
  await start(page);
  await load(page, 'native');
  const a = await box(page, '[data-node="a"]');
  const b = await box(page, '[data-node="b"]');
  const mid: [number, number] = [(a.x + a.width + b.x) / 2, a.y + a.height / 2];
  await page.mouse.move(mid[0], mid[1]);
  const hb = page.getByTestId('hover-bond');
  await expect(hb).toHaveAttribute('fill', '#ccffdd');
  await expect(hb).toHaveAttribute('stroke', '#0097a8');
  await page.mouse.click(mid[0], mid[1]);
  const sb = page.getByTestId('selected-bond');
  await expect(sb).toHaveAttribute('fill', '#57ff8f');
  await expect(sb).toHaveAttribute('stroke', '#57ff8f');
  const [cx, cy] = centre(a);
  await page.mouse.move(cx, cy - 5);
  await expect(page.getByTestId('hover-node')).toHaveAttribute('fill', '#ccffdd');
  await expect(page.getByTestId('hover-node')).toHaveAttribute('stroke', '#0097a8');
  await page.mouse.click(cx, cy - 5);
  await expect(page.getByTestId('selected-node').locator('rect').first()).toHaveAttribute('stroke', '#57ff8f');
  await page.screenshot({ path: `${SHOTS}/task-14b-selected.png` });
});

test('hovering a shape shows resize handles; dragging the bottom-right one resizes it in one undo step', async ({ page }) => {
  await start(page);
  await load(page, 'sample');
  const d = await doc(page);
  const lower = d.templates.reduce((m, t) => (t.y < m.y ? t : m));
  const before = lower;
  const r = await box(page, `[data-node="${lower.id}"]`);
  await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
  await expect(page.getByTestId('hover-handles')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/task-14b-hover-handles.png` });
  // The handles sit on the visible part of the picture (the hover box).
  const v = (await page.getByTestId('hover-node').boundingBox())!;
  // approach the corner from just outside: the handles must stay
  await page.mouse.move(v.x + v.width + 3, v.y + v.height + 3, { steps: 5 });
  await expect(page.getByTestId('hover-handles')).toBeVisible();
  expect(await cursor(page)).toBe('nwse-resize');
  await page.mouse.down();
  await page.mouse.move(v.x + v.width + 23, v.y + v.height + 23, { steps: 4 });
  await page.mouse.move(v.x + v.width + 43, v.y + v.height + 43, { steps: 4 });
  await page.mouse.up();
  const after = (await doc(page)).templates.find((t) => t.id === lower.id)!;
  expect(after.w).toBeGreaterThan(before.w);
  expect(after.w / after.h).toBeCloseTo(before.w / before.h, 3);
  await expect(page.getByTestId('selected-node')).toHaveCount(1);
  await page.keyboard.press('Control+z');
  const undone = (await doc(page)).templates.find((t) => t.id === lower.id)!;
  expect(undone.w).toBeCloseTo(before.w, 9);
  // Bond and Text tools show no handles
  await page.keyboard.press('b');
  await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2 + 2);
  await expect(page.getByTestId('hover-handles')).toHaveCount(0);
});

test('Add to canvas with an empty drawing adds no undo step', async ({ page }) => {
  await start(page);
  await load(page, 'native');
  await page.getByTitle('Open (Ctrl+O)').click();
  await page.getByRole('textbox').first().fill('{"format":"surface-chemistry-editor","version":1,"templates":[],"bonds":[],"labels":[]}');
  const before = await page.getByTitle('Undo (Ctrl+Z)').isDisabled();
  await page.getByRole('button', { name: 'Add to canvas' }).click();
  await page.keyboard.press('Escape');
  expect((await doc(page)).templates).toHaveLength(2);
  expect(await page.getByTitle('Undo (Ctrl+Z)').isDisabled()).toBe(before);
});

test('toolbar in Ketcher order: icon buttons with tooltips, file first, about and zoom menu last', async ({ page }) => {
  await start(page);
  const titles = await page.getByRole('toolbar', { name: 'Editor tools' }).locator('button').evaluateAll(
    (bs) => bs.map((b) => b.getAttribute('title')));
  expect(titles).toEqual(['Open (Ctrl+O)', 'Save (Ctrl+S)', 'Undo (Ctrl+Z)', 'Redo (Ctrl+Y)', 'Delete (Del)', 'Clear canvas (Ctrl+Del)', 'Select (Esc)',
    'Text (T): click a shape to add or edit its label', 'Bond (B)', 'About', 'Zoom']);
  // Icon-only, like Ketcher: the name is for screen readers and the tooltip, not shown as text.
  for (const name of ['Open', 'Save', 'Clear canvas', 'Select', 'Text', 'Bond']) {
    const b = page.getByRole('button', { name, exact: true });
    await expect(b).toHaveCount(1);
    await expect(b).toHaveText('');
  }
  await expect(page.getByTitle('Select (Esc)')).toHaveClass(/active/);
  await expect(page.getByRole('button', { name: 'Zoom' })).toHaveText(/^\d+%$/);
});

test('the zoom menu zooms in, out, to fit and to 100%', async ({ page }) => {
  await start(page);
  await load(page, 'sample');
  const percent = async () => Number((await page.getByRole('button', { name: 'Zoom' }).innerText()).replace('%', ''));
  const pick = async (item: string) => {
    await page.getByRole('button', { name: 'Zoom' }).click();
    await page.getByRole('menuitem', { name: item }).click();
    await expect(page.getByRole('menu')).toHaveCount(0);
  };
  await pick('100%');
  expect(await percent()).toBe(100);
  await pick('Zoom in (+)');
  expect(await percent()).toBe(125);
  await pick('Zoom out (−)');
  expect(await percent()).toBe(100);
  // Fit never goes above 100% (the zoom a drawing opens at), so it brings a zoomed-in view back down.
  await pick('Zoom in (+)');
  await pick('Fit (F)');
  expect(await percent()).toBeLessThanOrEqual(100);
  await expect(page.getByTestId('zoom-percent')).toHaveText(`${await percent()}%`);
});

/** Fit through the zoom menu. */
async function fit(page: Page) {
  await page.getByRole('button', { name: 'Zoom' }).click();
  await page.getByRole('menuitem', { name: 'Fit (F)' }).click();
}

test('after a pointer click on a thumbnail or toolbar button, Space pans right away', async ({ page }) => {
  await start(page);
  await firstThumb(page).click();
  expect(await page.evaluate(() => document.activeElement?.tagName)).toBe('BODY');
  await page.getByTitle('Text (T): click a shape to add or edit its label').click();
  await page.getByTitle('Select (Esc)').click();
  expect(await page.evaluate(() => document.activeElement?.tagName)).toBe('BODY');
  await page.keyboard.down(' ');
  expect(await cursor(page)).toBe('grab');
  await page.keyboard.up(' ');
  // Keyboard activation keeps focus on the button for keyboard users.
  await page.getByTitle('Select (Esc)').focus();
  await page.keyboard.press('Enter');
  expect(await page.evaluate(() => document.activeElement?.getAttribute('title'))).toBe('Select (Esc)');
});

test('label editor: Ctrl+, / Ctrl+. format, buttons show the active format, hint shown', async ({ page }) => {
  await start(page);
  await load(page, 'native');
  await page.mouse.dblclick(...centre(await box(page, '[data-node="a"]')));
  await expect(page.getByTestId('label-editor')).toBeVisible();
  await expect(page.getByTestId('label-editor')).toContainText('Enter to save · Esc to cancel');
  await page.keyboard.type('H');
  await page.keyboard.press('Control+,');
  await page.keyboard.type('2');
  await expect(page.getByTestId('fmt-subscript')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('fmt-superscript')).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('Control+.');
  await page.keyboard.type('+');
  await expect(page.getByTestId('fmt-superscript')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('fmt-subscript')).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('Enter');
  const runs = (await doc(page)).labels.find((l) => l.node === 'a')!.runs as { text: string; sub?: boolean; sup?: boolean }[];
  expect(runs).toEqual([{ text: 'H' }, { text: '2', sub: true }, { text: '+', sup: true }]);
});

test('label editor toolbar flips below a label at the top edge', async ({ page }) => {
  await start(page);
  await load(page, 'native');
  // Pan the drawing up until shape a sits at the top edge of the canvas.
  const canvasTop = (await box(page, '[data-testid="canvas"]')).y;
  const a = await box(page, '[data-node="a"]');
  await page.keyboard.down(' ');
  await page.mouse.move(700, 500); await page.mouse.down();
  await page.mouse.move(700, 500 - (a.y - canvasTop) - a.height / 2 + 15, { steps: 8 }); await page.mouse.up();
  await page.keyboard.up(' ');
  await page.mouse.dblclick(...centre(await box(page, '[data-node="a"]')));
  await expect(page.getByTestId('label-tools')).toHaveAttribute('data-placement', 'below');
  await page.keyboard.press('Escape');
});

test('a label dragged to the top edge is edited inside the canvas, never over the top bar', async ({ page }) => {
  await start(page);
  await load(page, 'native');
  const wrap = await box(page, '.ssc-canvas-wrap');
  // Drag label l so its top sits right at the top edge of the canvas.
  const l = await box(page, '[data-label="l"]');
  await page.mouse.move(l.x + 4, l.y + l.height / 2);
  await page.mouse.down();
  await page.mouse.move(l.x + 4, wrap.y + l.height / 2 + 1, { steps: 8 });
  await page.mouse.up();
  const moved = await box(page, '[data-label="l"]');
  expect(moved.y).toBeLessThan(wrap.y + 10);
  await page.mouse.dblclick(moved.x + 4, moved.y + moved.height / 2);
  await expect(page.getByTestId('label-editor')).toBeVisible();
  await expect(page.getByTestId('label-tools')).toHaveAttribute('data-placement', 'below');
  await page.waitForTimeout(200); // let the toolbar's pop-in finish before measuring
  for (const sel of ['[data-testid="label-editor"]', '[data-testid="label-tools"]', '.ssc-label-hint']) {
    const b = await box(page, sel);
    expect(b.y, sel).toBeGreaterThanOrEqual(wrap.y);
    expect(b.y + b.height, sel).toBeLessThanOrEqual(wrap.y + wrap.height);
  }
  await page.mouse.move(wrap.x + wrap.width - 20, wrap.y + wrap.height - 20);
  await page.screenshot({ path: `${SHOTS}/task-14c-label-editor-top-edge.png` });
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('label-editor')).toHaveCount(0);
});

test('Clear canvas: button and Ctrl+Del empty the drawing, Ctrl+Z restores it; off when empty or protected', async ({ page }) => {
  await start(page);
  const clear = page.getByRole('button', { name: 'Clear canvas' });
  await expect(clear).toBeDisabled();
  await load(page, 'native');
  await expect(clear).toBeEnabled();
  await clear.click();
  expect(await doc(page)).toMatchObject({ templates: [], bonds: [], labels: [] });
  expect(await page.evaluate(() => (window as any).surfaceEditor.isEmpty())).toBe(true);
  await expect(page.locator('[data-node]')).toHaveCount(0);
  await expect(clear).toBeDisabled();
  await page.keyboard.press('Control+z');
  expect((await doc(page)).templates).toHaveLength(2);
  expect((await doc(page)).bonds).toHaveLength(1);
  await page.keyboard.press('Control+Delete');
  expect((await doc(page)).templates).toHaveLength(0);
  // A protected file keeps its original molfile, so it cannot be cleared.
  const protectedMol = readFileSync('tests/fixtures/mixed_atoms_v2000.mol', 'utf8').replace('M  END', 'M  STY  1   1 SUP\nM  END');
  await page.evaluate((m) => (window as any).surfaceEditor.setMolecule(m), protectedMol);
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(clear).toBeDisabled();
  await page.keyboard.press('Control+Delete');
  expect(await page.evaluate(() => (window as any).surfaceEditor.getMolfile())).toBe(protectedMol);
});
