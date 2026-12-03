/**
 * Shrinks the photos embedded in the shape SVGs (public/polymerShapes) to at most SHAPE_PHOTO_SIZE px, once, so that
 * every picture that embeds a shape stays small. Nothing else in a file changes. Updates the checksums in
 * public/catalog/manifest.json. Uses the editor's own resize code in headless Chromium.
 * Usage: npm run compact-shapes
 */
import { chromium } from '@playwright/test';
import { createHash } from 'crypto';
import { readFileSync, readdirSync, writeFileSync } from 'fs';
import { compactPhotos, resizePhotoInBrowser, SHAPE_PHOTO_SIZE } from '../src/io/compactPhotos';

const dir = 'public/polymerShapes';
const manifestPath = 'public/catalog/manifest.json';
const files = ['basic', 'semantic'].flatMap((k) => readdirSync(`${dir}/${k}`).filter((f) => f.endsWith('.svg')).map((f) => `${k}/${f}`));

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  // The same function the editor runs, with the shape-file size in place of its PHOTO_SIZE.
  await page.evaluate(`window.resizePhoto = new Function('PHOTO_SIZE', 'return ' + ${JSON.stringify(resizePhotoInBrowser.toString())})(${SHAPE_PHOTO_SIZE})`);
  const resize = (base64: string) => page.evaluate((b) => (window as unknown as { resizePhoto: (s: string) => Promise<string | null> }).resizePhoto(b), base64);

  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as Record<string, string>;
  let changed = 0; let before = 0; let after = 0;
  for (const f of files) {
    const path = `${dir}/${f}`;
    const svg = readFileSync(path, 'utf8');
    const smaller = await compactPhotos(svg, resize);
    before += Buffer.byteLength(svg); after += Buffer.byteLength(smaller);
    if (smaller === svg) continue;
    writeFileSync(path, smaller);
    manifest[`polymerShapes/${f}`] = createHash('sha256').update(smaller).digest('hex');
    changed += 1;
  }
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`compact-shapes: ${changed} of ${files.length} files changed, ${(before / 1e6).toFixed(1)} MB -> ${(after / 1e6).toFixed(1)} MB`);
} finally {
  await browser.close();
}
