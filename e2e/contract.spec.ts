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

test('setMolecule("garbage") resolves and getMolfile returns a valid empty molfile', async ({ page }) => {
  await openHost(page);
  await call(page, 'setMolecule', sample731);
  await call(page, 'setMolecule', 'garbage');
  const mol = await call<string>(page, 'getMolfile');
  expect(mol).toContain('M  END');
  expect(mol).toMatch(/V2000/);
  expect(await call<boolean>(page, 'isEmpty')).toBe(true);
});

test('molfile with real atoms is protected: shown as notice, returned unchanged, no SVG', async ({ page }) => {
  const mixed = readFileSync('tests/fixtures/mixed_atoms_v3000.mol', 'utf8');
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

test('getSVG resolves with the title and 2 images', async ({ page }) => {
  await openHost(page);
  await call(page, 'setMolecule', sample731);
  const svg = await call<string>(page, 'getSVG');
  expect(svg).toContain('<title>epam-ketcher-ssc</title>');
  expect(svg.match(/<image /g)).toHaveLength(2);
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
