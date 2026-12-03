import { describe, it, expect } from 'vitest';
import { createHash } from 'crypto';
import { readFileSync, readdirSync } from 'fs';
import { SHAPE_PHOTO_SIZE } from '../../src/io/compactPhotos';
import { BASE_SCALE, MAX_ZOOM } from '../../src/canvas/useViewport';

const dir = 'public/polymerShapes';
const shapes = ['basic', 'semantic'].flatMap((k) => readdirSync(`${dir}/${k}`).filter((f) => f.endsWith('.svg')).map((f) => `${k}/${f}`));
const PHOTO = /data:image\/png;base64,((?:[A-Za-z0-9+/=\s]|&#1[03];)+)/g;

/** Width and height from a PNG's IHDR chunk. */
const pngSize = (base64: string) => {
  const png = Buffer.from(base64.replace(/&#1[03];|\s/g, ''), 'base64');
  expect(png.subarray(1, 4).toString()).toBe('PNG');
  return [png.readUInt32BE(16), png.readUInt32BE(20)];
};

describe('shape assets', () => {
  it('has every shape file', () => { expect(shapes).toHaveLength(94); });

  const photos = shapes.flatMap((f) => [...readFileSync(`${dir}/${f}`, 'utf8').matchAll(PHOTO)].map((m) => [f, ...pngSize(m[1])] as const));
  it('has the photo shapes', () => { expect(photos).toHaveLength(32); });

  // A larger photo only makes every picture that embeds the shape heavier.
  it(`embeds no photo larger than ${SHAPE_PHOTO_SIZE} px`, () => {
    expect(photos.filter(([, w, h]) => Math.max(w, h) > SHAPE_PHOTO_SIZE).map(([f, w, h]) => `${f} ${w}x${h}`)).toEqual([]);
  });

  // A 1x1 shape at the highest zoom on a 2x (high-DPI) screen.
  it('keeps every photo sharp at the highest zoom', () => {
    const needed = BASE_SCALE * MAX_ZOOM * 2;
    expect(photos.filter(([, w, h]) => Math.max(w, h) < needed).map(([f, w, h]) => `${f} ${w}x${h}`)).toEqual([]);
  });

  // Basic shapes are flat drawings that fill the shape's box. (Semantic shapes are pictures that keep their
  // proportions inside the box on purpose.)
  it('draws every basic shape across its whole box', () => {
    const off = shapes.filter((f) => f.startsWith('basic/')).filter((f) => {
      const root = /<svg\b[^>]*>/.exec(readFileSync(`${dir}/${f}`, 'utf8'))![0];
      if (/\spreserveAspectRatio="none"/.test(root)) return false;
      const attr = (a: string) => new RegExp(`\\s${a}="([^"]+)"`).exec(root)?.[1];
      const [, , vw, vh] = (attr('viewBox') ?? '').trim().split(/[\s,]+/).map(Number);
      const ratio = parseFloat(attr('width') ?? '') / parseFloat(attr('height') ?? '');
      return !(Math.abs(vw / vh - ratio) / ratio < 0.01);
    });
    expect(off).toEqual([]);
  });

  it('lists every shape file in the manifest with its checksum', () => {
    const manifest = JSON.parse(readFileSync('public/catalog/manifest.json', 'utf8')) as Record<string, string>;
    const sha = (p: string) => createHash('sha256').update(readFileSync(p)).digest('hex');
    expect(Object.keys(manifest).filter((k) => k.startsWith('polymerShapes/')).sort()).toEqual(shapes.map((f) => `polymerShapes/${f}`).sort());
    for (const f of shapes) expect(manifest[`polymerShapes/${f}`], f).toBe(sha(`${dir}/${f}`));
    expect(manifest['catalog/surfaceChemistryShapes.json']).toBe(sha('public/catalog/surfaceChemistryShapes.json'));
  });
});
