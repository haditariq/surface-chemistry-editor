import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseCatalog } from '../src/catalog/catalog';

const json = JSON.parse(fs.readFileSync('public/catalog/surfaceChemistryShapes.json', 'utf8'));
const catalog = parseCatalog(json, './');

describe('catalog', () => {
  it('catalog has 95 unique template ids', () => {
    expect(catalog.byId.size).toBe(95);
    expect(catalog.byId.has(66)).toBe(false);
  });
  it('template 93 is 3x1 and 2 is 2x1', () => {
    expect(catalog.byId.get(93)).toMatchObject({ w: 3, h: 1 });
    expect(catalog.byId.get(2)).toMatchObject({ w: 2, h: 1 });
  });
  it('ids 95/96 are polymerBead/polymerSurface', () => {
    expect(catalog.byId.get(95)?.iconName).toBe('polymerBead');
    expect(catalog.byId.get(96)?.iconName).toBe('polymerSurface');
  });
  it('every shape file exists on disk', () => {
    for (const s of catalog.byId.values()) {
      expect(fs.existsSync(`public${s.url.slice(1)}`), s.url).toBe(true);
    }
  });
  it('tabs mirror json', () => {
    expect(catalog.tabs.basic.map((t) => t.groups.length)).toEqual([3, 3, 2]);
  });
});
