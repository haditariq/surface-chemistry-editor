import { test, expect } from '@playwright/test';
import type { FrameLocator, Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

// The mixed V2000 fixture: 4 shapes and 10 C. Its R# shape at atom 6 splits the carbons into 2 molecules (4 C + 6 C).
const mixedV2000 = readFileSync('tests/fixtures/mixed_atoms_v2000.mol', 'utf8');
// The same fixture with file atom 4 as O and file atom 10 as N+ (M  CHG).
const hetero = readFileSync('tests/fixtures/mixed_hetero_v2000.mol', 'utf8');

type Tpl = { id: string; x: number; y: number; w: number; h: number; src?: number };
type Atom = { id: string; symbol: string; x: number; y: number; src?: number };
type NativeDoc = { templates: Tpl[]; molecules?: { id: string; atoms: Atom[] }[] };

async function openHost(page: Page) {
  await page.goto('/dev/host.html');
  await page.waitForFunction(() => document.getElementById('ed') && (document.getElementById('ed') as HTMLIFrameElement).contentWindow && !!(document.getElementById('ed') as any).contentWindow.surfaceEditor);
}
const call = <T>(page: Page, fn: string, arg?: unknown): Promise<T> =>
  page.evaluate(([f, a]) => (document.getElementById('ed') as any).contentWindow.surfaceEditor[f as string](a), [fn, arg] as const) as Promise<T>;

/** World -> page px (as the canvas transform does), measured from a drawn shape: its box gives the centre and the px-per-unit scale. */
async function toScreen(page: Page, frame: FrameLocator): Promise<(p: [number, number]) => [number, number]> {
  const doc = await call<NativeDoc>(page, 'getDocument');
  const t = doc.templates[0];
  const b = await frame.locator(`[data-node="${t.id}"]`).boundingBox();
  if (!b) throw new Error('shape not drawn');
  const k = b.width / t.w;
  const cx = b.x + b.width / 2;
  const cy = b.y + b.height / 2;
  return ([x, y]) => [cx + (x - t.x) * k, cy - (y - t.y) * k]; // world y points up
}

/** The counts line and the atom and bond blocks of a V2000 molfile. */
function ctab(mol: string) {
  const lines = mol.split('\n');
  const [na, nb] = [Number(lines[3].slice(0, 3)), Number(lines[3].slice(3, 6))];
  const atoms = lines.slice(4, 4 + na);
  return { atoms, bonds: lines.slice(4 + na, 4 + na + nb), symbols: atoms.map((l) => l.slice(31, 34).trim()) };
}

test('locked molecules: shown, bonded to a shape, selected, deleted and restored', async ({ page }) => {
  await openHost(page);
  await call(page, 'setMolecule', mixedV2000);
  const frame = page.frameLocator('#ed');
  await expect(frame.locator('[data-molecule]')).toHaveCount(2);
  await expect(frame.getByRole('alert')).toHaveCount(0);
  await expect(frame.locator('[data-molecule] title').first()).toHaveText('Locked molecule — edit it in Ketcher');

  const before = ctab(await call<string>(page, 'getMolfile'));
  const doc = await call<NativeDoc>(page, 'getDocument');
  const atoms = doc.molecules!.flatMap((m) => m.atoms);
  // The shape at file atom 13 has no bonds; file atoms 3 and 4 are bonded carbons.
  const shape = doc.templates.find((t) => t.src === 13)!;
  const c3 = atoms.find((a) => a.src === 3)!;
  const c4 = atoms.find((a) => a.src === 4)!;
  expect([c3.symbol, c4.symbol]).toEqual(['C', 'C']);
  const screen = await toScreen(page, frame);

  // Bond tool: drag from the shape to carbon 3.
  const [sx, sy] = screen([shape.x, shape.y]);
  await page.mouse.click(sx, sy); // focus the editor frame for the shortcut
  await page.keyboard.press('b');
  const [ax, ay] = screen([c3.x, c3.y]);
  await page.mouse.move(sx, sy);
  await page.mouse.down();
  await page.mouse.move(ax, ay, { steps: 8 });
  await expect(frame.getByTestId('hover-atom')).toBeVisible();
  await page.mouse.up();

  const after = ctab(await call<string>(page, 'getMolfile'));
  expect(after.bonds).toHaveLength(before.bonds.length + 1);
  // Chemistry unchanged: the same atoms in the same order, and every old bond line kept.
  expect(after.symbols).toEqual(before.symbols);
  expect(after.atoms.map((l) => l.slice(30))).toEqual(before.atoms.map((l) => l.slice(30)));
  expect(after.bonds.slice(0, before.bonds.length)).toEqual(before.bonds);
  const added = after.bonds[before.bonds.length];
  // The new bond joins file atom 14 (the shape) and file atom 4 (carbon 3), as a single bond.
  expect([Number(added.slice(0, 3)), Number(added.slice(3, 6))].sort((a, b) => a - b)).toEqual([4, 14]);
  expect(Number(added.slice(6, 9))).toBe(1);

  // Select tool: click the C3–C4 bond, delete the molecule, undo.
  await page.keyboard.press('Escape');
  const [mx, my] = screen([(c3.x + c4.x) / 2, (c3.y + c4.y) / 2]);
  await page.mouse.click(mx, my);
  await expect(frame.getByTestId('selected-molecule')).toHaveCount(1);
  await page.keyboard.press('Delete');
  await expect(frame.locator('[data-molecule]')).toHaveCount(1);
  expect(ctab(await call<string>(page, 'getMolfile')).symbols.filter((s) => s === 'C')).toHaveLength(6);
  await page.keyboard.press('Control+z');
  await expect(frame.locator('[data-molecule]')).toHaveCount(2);
  expect(ctab(await call<string>(page, 'getMolfile'))).toEqual(after);
});

test('atom labels: O and charged N drawn on the canvas and in getSVG', async ({ page }) => {
  await openHost(page);
  await call(page, 'setMolecule', hetero);
  const frame = page.frameLocator('#ed');
  const labels = frame.locator('[data-molecule] text');
  await expect(labels).toHaveCount(2);
  await expect(labels.filter({ hasText: /^O$/ })).toHaveCount(1);
  const n = labels.filter({ hasText: /^NH2\+$/ });
  await expect(n).toHaveCount(1);
  await expect(n.locator('tspan')).toHaveText(['2', '+']); // subscript H count, superscript charge
  const svg = await call<string>(page, 'getSVG');
  expect(svg).toContain('data-atom=');
});

test('a molecule-only drawing is not shown as an empty canvas', async ({ page }) => {
  await openHost(page);
  const ethane = '\n  test\n\n  2  1  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0\n'
    + '    1.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0\n  1  2  1  0  0  0  0\nM  END\n$$$$\n';
  await call(page, 'setMolecule', ethane);
  const frame = page.frameLocator('#ed');
  await expect(frame.locator('[data-molecule]')).toHaveCount(1);
  await expect(frame.getByTestId('empty-placeholder')).toHaveCount(0);
  await expect(frame.getByTestId('hint-text')).not.toContainText('Drag a shape from the left panel');
  expect(await call<boolean>(page, 'isEmpty')).toBe(false);
});

test('S-groups: brackets and labels drawn as Indigo draws them, on the canvas and in getSVG', async ({ page }) => {
  await openHost(page);
  const atom = (x: number, y: number, s: string) => `${x.toFixed(4).padStart(10)}${y.toFixed(4).padStart(10)}    0.0000 ${s.padEnd(3)} 0${'  0'.repeat(11)}`;
  const sru = ['', '  test', '', '  5  4  0  0  0  0  0  0  0  0999 V2000',
    atom(0, 0, 'N'), atom(1, 0, 'S'), atom(1.5, 0.87, 'O'), atom(2.5, 0.87, 'N'), atom(3, 0, 'C'),
    '  1  2  1  0  0  0  0', '  2  3  1  0  0  0  0', '  3  4  1  0  0  0  0', '  4  5  1  0  0  0  0',
    'M  STY  1   1 SRU', 'M  SLB  1   1   1', 'M  SCN  1   1 HH ', 'M  SMT   1 n', 'M  SAL   1  2   2   3', 'M  SBL   1  2   1   3',
    'M  SDI   1  4    0.5000   -0.5000    0.5000    1.5000', 'M  SDI   1  4    2.0000    1.5000    2.0000   -0.5000', 'M  END', '$$$$', ''].join('\n');
  await call(page, 'setMolecule', sru);
  const frame = page.frameLocator('#ed');
  const brackets = frame.locator('[data-sgroup-bracket]');
  await expect(brackets).toHaveCount(2);
  const [left, right] = [(await brackets.nth(0).boundingBox())!, (await brackets.nth(1).boundingBox())!];
  expect(left.x).toBeLessThan(right.x);
  // The bracket is 2 bonds high and its ticks point inwards, so it is much higher than wide.
  expect(right.height).toBeGreaterThan(right.width * 3);
  const n = (await frame.locator('[data-sgroup-text="sub"]').boundingBox())!;
  const hh = (await frame.locator('[data-sgroup-text="sup"]').boundingBox())!;
  await expect(frame.locator('[data-sgroup-text="sub"]')).toHaveText('n');
  await expect(frame.locator('[data-sgroup-text="sup"]')).toHaveText('hh');
  expect(n.x).toBeGreaterThan(right.x + right.width - 2); // right of the right bracket
  expect(n.y).toBeGreaterThan(hh.y + right.height / 2); // n at the bottom, hh at the top
  const svg = await call<string>(page, 'getSVG');
  expect(svg.match(/data-sgroup-bracket/g)).toHaveLength(2);
  expect(svg).toMatch(/data-sgroup-text="sub"[^>]*>n</);
  // The group is still written back unchanged.
  expect(await call<string>(page, 'getMolfile')).toContain('M  SCN  1   1 HH');
});

test('dragging a shape across atom labels selects no text', async ({ page }) => {
  await openHost(page);
  await call(page, 'setMolecule', hetero);
  const frame = page.frameLocator('#ed');
  await expect(frame.locator('[data-molecule] text')).toHaveCount(2);
  const doc = await call<NativeDoc>(page, 'getDocument');
  const shape = doc.templates[0];
  const screen = await toScreen(page, frame);
  const [sx, sy] = screen([shape.x, shape.y]);
  const labels = await frame.locator('[data-molecule] text').evaluateAll((nodes) => nodes.map((n) => {
    const r = n.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2];
  }));
  const frameBox = (await page.locator('#ed').boundingBox())!;
  await page.mouse.move(sx, sy);
  await page.mouse.down();
  // Across every label and back, as a user moving a shape around the molecule does.
  for (const [lx, ly] of labels) await page.mouse.move(frameBox.x + lx, frameBox.y + ly, { steps: 10 });
  await page.mouse.move(sx + 5, sy + 5, { steps: 10 });
  await page.mouse.up();
  const selected = await page.locator('#ed').evaluate((f) => (f as HTMLIFrameElement).contentWindow!.getSelection()!.toString());
  expect(selected).toBe('');
});

// Template 96 (a surface) is a thin bar in the middle of its box; template 95 (a bead) fills its box; template 42 is
// a photo, saved here in an older, square box: it is drawn stretched to that box, in every browser.
const threeShapes = (() => {
  const at = (x: number, s: string) => `${x.toFixed(4).padStart(10)}    0.0000    0.0000 ${s.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`;
  return ['', '  test', '', '  3  0  0  0  0  0  0  0  0  0999 V2000', at(0, 'R#'), at(4, 'R#'), at(8, 'R#'), 'M  END',
    '> <PolymersList>', '0/96/1.00-2.00 1/95/2.00-2.00 2/42/2.00-2.00', '$$$$', ''].join('\n');
})();

test('the hover and selection boxes fit the visible part of a shape', async ({ page }) => {
  await openHost(page);
  await call(page, 'setMolecule', threeShapes);
  const frame = page.frameLocator('#ed');
  const doc = await call<NativeDoc>(page, 'getDocument');
  const [photo, bead, stretched] = [doc.templates.find((t) => t.x < 2)!, doc.templates.find((t) => t.x > 2 && t.x < 6)!,
    doc.templates.find((t) => t.x > 6)!];
  const boxes = async (id: string) => {
    const image = (await frame.locator(`[data-node="${id}"]`).boundingBox())!;
    await page.mouse.move(image.x + image.width / 2, image.y + image.height / 2);
    // The hover box appears once the shape's visible part has been measured.
    await expect.poll(async () => (await frame.getByTestId('hover-node').boundingBox())?.height ?? 0).toBeGreaterThan(0);
    await page.waitForTimeout(300);
    return { image, hover: (await frame.getByTestId('hover-node').boundingBox())! };
  };
  const p = await boxes(photo.id);
  // The bar fills about the middle quarter of its box in height: the hover box is much lower, and inside the box.
  expect(p.hover.height).toBeLessThan(p.image.height * 0.75);
  expect(p.hover.y).toBeGreaterThanOrEqual(p.image.y - 2);
  expect(p.hover.y + p.hover.height).toBeLessThanOrEqual(p.image.y + p.image.height + 2);
  const b = await boxes(bead.id);
  expect(b.hover.height).toBeGreaterThan(b.image.height * 0.9);
  // The hover box follows what is drawn: the stretched photo fills its whole box.
  const s = await boxes(stretched.id);
  expect(s.hover.height).toBeGreaterThan(s.image.height * 0.9);

  // Selecting the photo: the tinted box fits too, and so do the resize handles.
  await page.mouse.click(p.image.x + p.image.width / 2, p.image.y + p.image.height / 2);
  const selectedBox = async () => (await frame.getByTestId('selected-node').locator('rect').first().boundingBox())!;
  const selected = await selectedBox();
  expect(selected.height).toBeLessThan(p.image.height * 0.75);
  const centre = async (handle: string) => {
    const r = (await frame.getByTestId(handle).boundingBox())!;
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  };
  const nw = await centre('handle-nw');
  expect(Math.abs(nw.x - selected.x)).toBeLessThanOrEqual(2);
  expect(Math.abs(nw.y - selected.y)).toBeLessThanOrEqual(2);

  // Dragging the fitted corner: the visible corner follows the pointer, the opposite visible corner stays.
  await page.mouse.move(nw.x, nw.y);
  await page.mouse.down();
  await page.mouse.move(nw.x - 30, nw.y - 30, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => Math.round((await selectedBox()).y)).toBeLessThan(Math.round(selected.y) - 10);
  const after = await selectedBox();
  expect(Math.abs(after.x + after.width - (selected.x + selected.width))).toBeLessThanOrEqual(2);
  expect(Math.abs(after.y + after.height - (selected.y + selected.height))).toBeLessThanOrEqual(2);
  expect(Math.abs(after.y - (nw.y - 30))).toBeLessThanOrEqual(3);
});
