import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

const sample731 = readFileSync('tests/fixtures/sample731.mol', 'utf8');

async function openHost(page: Page) {
  await page.goto('/dev/host.html');
  await page.waitForFunction(() => document.getElementById('ed') && (document.getElementById('ed') as HTMLIFrameElement).contentWindow && !!(document.getElementById('ed') as any).contentWindow.surfaceEditor);
}
const call = <T>(page: Page, fn: string, arg?: unknown): Promise<T> =>
  page.evaluate(([f, a]) => (document.getElementById('ed') as any).contentWindow.surfaceEditor[f as string](a), [fn, arg] as const) as Promise<T>;

test('init posted exactly once', async ({ page }) => {
  await openHost(page);
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => (window as any).__inits)).toBe(1);
});

test('setMolecule(sample731) -> getMolfile keeps the polymer list', async ({ page }) => {
  await openHost(page);
  await call(page, 'setMolecule', sample731);
  const mol = await call<string>(page, 'getMolfile');
  expect(mol).toContain('0/93/1.00-3.00 1/2/1.00-2.00');
  expect(await call<boolean>(page, 'isEmpty')).toBe(false);
});

test('setMolecule("garbage") keeps the text unchanged instead of a blank drawing that a save would write over it', async ({ page }) => {
  await openHost(page);
  await call(page, 'setMolecule', sample731);
  await call(page, 'setMolecule', 'garbage');
  expect(await call<string>(page, 'getMolfile')).toBe('garbage');
  expect(await call<string>(page, 'getSVG')).toBe('');
  expect(await call<boolean>(page, 'isEmpty')).toBe(false);
  await expect(page.frameLocator('#ed').getByRole('alert')).toContainText('could not be read completely');
});

test('setMolecule fits the view so every loaded shape is visible', async ({ page }) => {
  await openHost(page);
  await call(page, 'setMolecule', sample731);
  const frame = page.frameLocator('#ed');
  await expect(frame.locator('image[data-node]')).toHaveCount(2);
  // Both rects are measured inside the iframe, so they share one coordinate system.
  const canvas = await frame.getByTestId('canvas').evaluate((e) => e.getBoundingClientRect().toJSON());
  for (const box of await frame.locator('image[data-node]').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON()))) {
    expect(box.left).toBeGreaterThanOrEqual(canvas.left - 1);
    expect(box.top).toBeGreaterThanOrEqual(canvas.top - 1);
    expect(box.right).toBeLessThanOrEqual(canvas.right + 1);
    expect(box.bottom).toBeLessThanOrEqual(canvas.bottom + 1);
  }
});

test('molfile with unsupported features is protected: shown as notice, returned unchanged, no SVG', async ({ page }) => {
  const mixed = readFileSync('tests/fixtures/mixed_atoms_v2000.mol', 'utf8').replace('M  END', 'M  STY  1   1 SUP\nM  END');
  await openHost(page);
  await call(page, 'setMolecule', mixed);
  expect(await call<string>(page, 'getMolfile')).toBe(mixed);
  expect(await call<string>(page, 'getSVG')).toBe('');
  expect(await call<boolean>(page, 'isEmpty')).toBe(false);
  const frame = page.frameLocator('#ed');
  await expect(frame.getByRole('alert')).toContainText('Ketcher');
  // Loading a normal structure lifts the protection.
  await call(page, 'setMolecule', sample731);
  expect(await call<string>(page, 'getMolfile')).toContain('0/93/1.00-3.00 1/2/1.00-2.00');
  await expect(frame.getByRole('alert')).toHaveCount(0);
});

test('mixed molfile with shapes and real atoms opens without protection', async ({ page }) => {
  await openHost(page);
  await call(page, 'setMolecule', readFileSync('tests/fixtures/mixed_atoms_v2000.mol', 'utf8'));
  expect(await call<boolean>(page, 'isEmpty')).toBe(false);
  await expect(page.frameLocator('#ed').getByRole('alert')).toHaveCount(0);
});

test('getSVG resolves with the title and one drawn picture per shape', async ({ page }) => {
  await openHost(page);
  await call(page, 'setMolecule', sample731);
  const svg = await call<string>(page, 'getSVG');
  expect(svg).toContain('<title>epam-ketcher-ssc</title>');
  expect(svg.match(/<use /g)).toHaveLength(2);
});

// Template 42 embeds a 1000 px photo (about 900 kB). Two of them must not make a picture of several MB.
test('getSVG sends photos at most 300 px and each shape picture once', async ({ page }) => {
  const at = (x: number, s: string) => `${x.toFixed(4).padStart(10)}    0.0000    0.0000 ${s.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`;
  const mol = ['', '  test', '', '  2  0  0  0  0  0  0  0  0  0999 V2000', at(0, 'R#'), at(4, 'R#'), 'M  END',
    '> <PolymersList>', '0/42/2.00-2.00 1/42/2.00-2.00', '$$$$', ''].join('\n');
  await openHost(page);
  await call(page, 'setMolecule', mol);
  const svg = await call<string>(page, 'getSVG');
  expect(svg.match(/<use /g)).toHaveLength(2);
  const pictures = [...svg.matchAll(/data:image\/svg\+xml;base64,([^"]+)/g)].map((m) => Buffer.from(m[1], 'base64').toString('utf8'));
  expect(pictures).toHaveLength(1);
  const photos = [...pictures[0].matchAll(/data:image\/png;base64,([^"]+)/g)].map((m) => Buffer.from(m[1].replace(/&#1[03];|\s/g, ''), 'base64'));
  expect(photos).toHaveLength(1);
  const [w, h] = [photos[0].readUInt32BE(16), photos[0].readUInt32BE(20)];
  expect(Math.max(w, h)).toBeLessThanOrEqual(300);
  expect(Math.max(w, h)).toBeGreaterThanOrEqual(200);
  expect(svg.length).toBeLessThan(300_000);
});

test('subscribe fires on change and unsubscribes', async ({ page }) => {
  await openHost(page);
  const n = await page.evaluate(async (mol) => {
    const e = (document.getElementById('ed') as any).contentWindow.surfaceEditor;
    let c = 0;
    const off = e.subscribe('change', () => { c += 1; });
    await e.setMolecule(mol);
    await new Promise((r) => setTimeout(r, 100));
    const after = c;
    off();
    await e.setMolecule('');
    await new Promise((r) => setTimeout(r, 100));
    return [after, c];
  }, sample731);
  expect(n[0]).toBeGreaterThan(0);
  expect(n[1]).toBe(n[0]);
});

test('screenshot of the exported sample731 picture', async ({ page }) => {
  await openHost(page);
  await page.click('#load');
  await page.waitForFunction(() => !(document.getElementById('ed') as any).contentWindow.surfaceEditor.isEmpty());
  await page.click('#svg');
  await page.waitForFunction(() => (document.getElementById('pic') as HTMLImageElement).complete && (document.getElementById('pic') as HTMLImageElement).naturalWidth > 0);
  const shot = process.env.SSC_SHOT;
  if (shot) await page.locator('#pic').screenshot({ path: shot });
});

test('undo back to the initial document notifies the host', async ({ page }) => {
  await openHost(page);
  const r = await page.evaluate(async () => {
    const e = (document.getElementById('ed') as any).contentWindow.surfaceEditor;
    let c = 0;
    e.subscribe('change', () => { c += 1; });
    const doc = { format: 'surface-chemistry-editor', version: 1, bonds: [], labels: [],
      templates: [{ id: 't1', templateId: 2, x: 0, y: 0, w: 2, h: 1 }] };
    e.setDocument(doc);
    await new Promise((r) => setTimeout(r, 100));
    const afterSet = c;
    return { afterSet, empty: e.isEmpty() };
  });
  expect(r.afterSet).toBeGreaterThan(0);
  expect(r.empty).toBe(false);
  await page.frameLocator('#ed').locator('body').click({ position: { x: 5, y: 5 } });
  await page.evaluate(() => {
    const w = (document.getElementById('ed') as any).contentWindow;
    w.__c = 0; w.surfaceEditor.subscribe('change', () => { w.__c += 1; });
  });
  await page.keyboard.press('Control+z');
  await page.waitForFunction(() => (document.getElementById('ed') as any).contentWindow.__c > 0);
  expect(await call<boolean>(page, 'isEmpty')).toBe(true);
  expect(await call<string>(page, 'getMolfile')).not.toContain('PolymersList');
});
