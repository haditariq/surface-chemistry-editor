import { describe, it, expect } from 'vitest';
import { writeMolfile } from '../../src/io/molfileWriter';
import { readMolfile } from '../../src/io/molfileReader';
import { fromNative, toNative } from '../../src/io/nativeFormat';
import { exportSvg } from '../../src/io/svgExport';
import type { Catalog } from '../../src/catalog/catalog';
import type { Doc } from '../../src/model/types';

const catalog = {
  byId: new Map([[1, { templateId: 1, iconName: 'a', category: 'basic', w: 2, h: 1, url: 'x' }]]),
  tabs: { basic: [], semantic: [] },
} as unknown as Catalog;
const doc: Doc = {
  templates: [{ id: 't1', templateId: 1, x: 0, y: 0, w: 2.5, h: 1.25 }],
  bonds: [], labels: [],
};

describe('non-catalog size 2.5 x 1.25', () => {
  it('molfile writes h-w and the reader restores it', () => {
    const mol = writeMolfile(doc);
    expect(mol).toContain('0/1/1.25-2.50');
    const back = readMolfile(mol, catalog).doc;
    expect(back.templates[0]).toMatchObject({ w: 2.5, h: 1.25 });
  });
  it('native JSON round-trips the size', () => {
    const back = fromNative(JSON.parse(JSON.stringify(toNative(doc))));
    expect(back.templates[0]).toMatchObject({ w: 2.5, h: 1.25 });
  });
  it('exportSvg draws the image at the new size (40 px/unit)', () => {
    const svg = exportSvg(doc, new Map([[1, '<svg xmlns="http://www.w3.org/2000/svg"/>']]));
    expect(svg).toMatch(/<image [^>]*width="100"[^>]*height="50"/);
  });
});
