import { describe, it, expect } from 'vitest';
import { createHash } from 'crypto';
import { readFileSync, readdirSync } from 'fs';
import { SHAPE_PHOTO_SIZE } from '../../src/io/compactPhotos';
import { BASE_SCALE, MAX_ZOOM } from '../../src/canvas/useViewport';

const dir = 'public/polymerShapes';
const shapes = ['basic', 'semantic'].flatMap((k) => readdirSync(`${dir}/${k}`).filter((f) => f.endsWith('.svg')).map((f) => `${k}/${f}`));
const PHOTO = /data:image\/png;base64,((?:[A-Za-z0-9+/=\s]|&#1[03];)+)/g;

const rootTag = (f: string) => /<svg\b[^>]*>/.exec(readFileSync(`${dir}/${f}`, 'utf8'))![0];
const attr = (root: string, a: string) => new RegExp(`\\s${a}="([^"]+)"`).exec(root)?.[1];
const viewBoxRatio = (root: string) => {
  const [, , vw, vh] = (attr(root, 'viewBox') ?? '').trim().split(/[\s,]+/).map(Number);
  return vw / vh;
};
type CatalogShape = { category: string; iconName: string; width: number; height: number };
/** Every shape of the catalogue with its category (basic or semantic). */
const catalogShapes = (): CatalogShape[] => {
  const catalog = JSON.parse(readFileSync('public/catalog/surfaceChemistryShapes.json', 'utf8')) as
    Record<string, { subTabs: { shapes: { iconName: string; width: number; height: number }[] }[] }[]>;
  return Object.entries(catalog).flatMap(([category, tabs]) =>
    tabs.flatMap((tab) => tab.subTabs.flatMap((group) => group.shapes.map((s) => ({ category, ...s })))));
};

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

  // A file whose width and height do not match its viewBox draws with empty bands in Chromium and stretched in
  // Firefox, so every shape would look different in the two browsers.
  it('draws every shape across its whole box', () => {
    const off = shapes.filter((f) => {
      const root = rootTag(f);
      if (/\spreserveAspectRatio="none"/.test(root)) return false;
      const ratio = parseFloat(attr(root, 'width') ?? '') / parseFloat(attr(root, 'height') ?? '');
      return !(Math.abs(viewBoxRatio(root) - ratio) / ratio < 0.01);
    });
    expect(off).toEqual([]);
  });

  // Semantic shapes are pictures: a new shape gets a box with the picture's own proportions, so it is not stretched.
  it('gives every semantic shape a box with its picture\'s proportions', () => {
    const off = catalogShapes().filter(({ category }) => category === 'semantic').filter(({ iconName, width, height }) => {
      const picture = viewBoxRatio(rootTag(`semantic/${iconName}.svg`));
      return !(Math.abs(width / height - picture) / picture <= 0.05);
    }).map(({ iconName, width, height }) => `${iconName} ${width}x${height}`);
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
