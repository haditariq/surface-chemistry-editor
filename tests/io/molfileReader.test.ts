import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'fs';
import { readMolfile } from '../../src/io/molfileReader';
import { fromNative, toNative } from '../../src/io/nativeFormat';
import { writeMolfile } from '../../src/io/molfileWriter';
import { parseCatalog } from '../../src/catalog/catalog';
import { BOND_TYPES } from '../../src/model/bondTypes';
import { EMPTY_DOC } from '../../src/model/types';
import type { Doc, TemplateNode } from '../../src/model/types';

const catalog = parseCatalog(JSON.parse(readFileSync('public/catalog/surfaceChemistryShapes.json', 'utf8')), './');
const fixture = (n: string) => readFileSync(`tests/fixtures/${n}`, 'utf8');

// Deterministic ids that do not depend on call order: t1, t2 / b1 / l1 ...
const counterIds = () => {
  const n: Record<string, number> = {};
  return (p: string) => `${p}${(n[p] = (n[p] ?? 0) + 1)}`;
};
const read = (text: string) => readMolfile(text, catalog, counterIds());

describe('readMolfile foreign atoms', () => {
  it('lists real atoms in a mixed V2000 file (legacy A pseudo-atom is not one)', () => {
    const { foreignAtoms } = read(fixture('mixed_atoms_v2000.mol'));
    expect(foreignAtoms).toHaveLength(10);
    expect(new Set(foreignAtoms)).toEqual(new Set(['C']));
  });
  it('lists real atoms in a mixed V3000 file (R# is not one)', () => {
    const { foreignAtoms } = read(fixture('mixed_atoms_v3000.mol'));
    expect(foreignAtoms).toHaveLength(21);
  });
  it('pure surface files have none', () => {
    expect(read(fixture('sample731.mol')).foreignAtoms).toEqual([]);
    expect(read(fixture('polymer_multi_template.mol')).foreignAtoms).toEqual([]);
    expect(read('garbage').foreignAtoms).toEqual([]);
  });
});

describe('readMolfile', () => {
  it('reads sample731', () => {
    const { doc } = read(fixture('sample731.mol'));
    expect(doc.templates.map((t) => t.templateId)).toEqual([93, 2]);
    expect(doc.templates[0]).toMatchObject({ x: 18.975, y: -7.3, w: 3, h: 1 });
    expect(doc.bonds).toHaveLength(1);
    expect(doc.bonds[0]).toMatchObject({ type: 'single', from: { node: 't1', anchor: [0, 0] }, to: { node: 't2', anchor: [0, 0] } });
    const byNode = Object.fromEntries(doc.labels.map((l) => [l.node, l]));
    expect(byNode.t1.runs).toEqual([{ text: 'A-2o4' }]);
    expect(byNode.t2.runs).toEqual([{ text: '10% PtPd' }]);
    expect(byNode.t1.offset).toEqual([1.75, 0]); // default: w/2 + 0.25 with w = 3
  });

  it('reads CRLF input', () => {
    const lf = read(fixture('sample731.mol'));
    const crlf = read(fixture('sample731.crlf.mol'));
    expect(fixture('sample731.crlf.mol')).toContain('\r\n');
    expect(crlf).toEqual(lf);
    expect(read(fixture('sample731.mol').replace(/\n/g, '\r')).doc).toEqual(lf.doc);
  });

  it('reads polymer_multi_template', () => {
    const { doc, warnings } = read(fixture('polymer_multi_template.mol'));
    expect(doc.templates.map((t) => t.templateId)).toEqual([52, 52, 52, 24, 53, 35]);
    expect(doc.templates[3]).toMatchObject({ w: 1, h: 1 });
    expect(doc.templates[5]).toMatchObject({ w: 2, h: 2 });
    expect(doc.templates[0]).toMatchObject({ x: 2.025, y: -2.025, w: 2, h: 1.5 });
    expect(warnings.length).toBeGreaterThan(0);
  });

  it('reads polymer_single_template', () => {
    const { doc } = read(fixture('polymer_single_template.mol'));
    expect(doc.templates.map((t) => t.templateId)).toEqual([52]);
  });

  it('reads polymer_broken_legacy without throwing', () => {
    const r = read(fixture('polymer_broken_legacy.mol'));
    expect(r.doc.templates.map((t) => t.templateId)).toEqual([52, 52, 52, 24, 53, 35]);
  });

  it('garbage input yields empty doc with warning', () => {
    for (const bad of ['', '   \n ', 'hello world', '\u0000\u0001garbage\n\n\n', '{"a":1}', 'x\ny\nz\n  9 9 junk V2000\n']) {
      const r = read(bad);
      expect(r.doc).toEqual(EMPTY_DOC);
      expect(r.warnings.length).toBeGreaterThan(0);
    }
    // truncated CTAB must not throw
    expect(() => read('\n\n\n  5  5  0  0  0  0  0  0  0  0999 V2000\n 1.0 2.0 0.0 R#\n')).not.toThrow();
  });

  it('unknown template becomes 1x1 node with warning', () => {
    const text = fixture('sample731.mol').replace('0/93/1.00-3.00', '0/999');
    const { doc, warnings } = read(text);
    expect(doc.templates[0]).toMatchObject({ templateId: 999, w: 1, h: 1 });
    expect(warnings.join()).toContain('999');
  });

  it('legacy 0 / 0s map to bead 95 / surface 96', () => {
    const text = fixture('sample731.mol').replace('0/93/1.00-3.00 1/2/1.00-2.00', '0 0s');
    const { doc } = read(text);
    expect(doc.templates.map((t) => t.templateId)).toEqual([95, 96]);
    expect(doc.templates[1]).toMatchObject({ w: catalog.byId.get(96)!.w, h: catalog.byId.get(96)!.h });
  });

  it('legacy A n / t_x_y aliases give templates', () => {
    const text = fixture('sample731.mol').replace(/> <PolymersList>\n.*\n/, '')
      .replace('M  END', 'A    1\nt_93_0\nA    2\nt_2_1\nM  END');
    expect(read(text).doc.templates.map((t) => t.templateId)).toEqual([93, 2]);
  });

  it('reads 4-field TextNode with # in content and keeps key', () => {
    const text = fixture('sample731.mol').replace(/> <TextNode>[\s\S]*> <\/TextNode>/,
      '> <TextNode>\n0#abc123#t_93_0#{"blocks":[{"key":"abc123","text":"Pt#2 µ","type":"unstyled","depth":0,"inlineStyleRanges":[],"entityRanges":[],"data":{}}],"entityMap":{}}\n> </TextNode>');
    const { doc } = read(text);
    expect(doc.labels).toHaveLength(1);
    expect(doc.labels[0]).toMatchObject({ node: 't1', key: 'abc123', runs: [{ text: 'Pt#2 µ' }] });
  });

  it('applies SurfaceEditorLayout', () => {
    const text = fixture('sample731.mol').replace('$$$$',
      '> <SurfaceEditorLayout>\n{"v":1,"bonds":[[0,[0,0.5],[0,-0.5]]],"labels":[[0,[1.9,0]],[1,[1.4,0]]]}\n$$$$');
    const { doc } = read(text);
    expect(doc.bonds[0].from.anchor).toEqual([0, 0.5]);
    expect(doc.bonds[0].to.anchor).toEqual([0, -0.5]);
    expect(doc.labels.find((l) => l.node === 't1')!.offset).toEqual([1.9, 0]);
    expect(doc.labels.find((l) => l.node === 't2')!.offset).toEqual([1.4, 0]);
  });

  it('SurfaceChemistry block gives sizes, labels (plain and rich), keys, offsets and anchors', () => {
    const block = {
      v: 2,
      shapes: [
        { atom: 0, template: 93, h: 1.5, w: 4, label: { text: 'A-203', runs: [{ t: 'A-20' }, { t: '3', sub: true }], key: 'ym6gft', dx: 2.25, dy: 0.5 } },
        { atom: 1, template: 2, h: 1, w: 2, label: { text: '10% PtPd', dx: 1.25, dy: 0 } },
      ],
      bonds: [{ bond: 0, type: 'single', from: [0, 0.5], to: [0, -0.5] }],
    };
    const text = fixture('sample731.mol').replace('$$$$', `> <SurfaceChemistry>\n${JSON.stringify(block)}\n$$$$`);
    const { doc, warnings } = read(text);
    expect(warnings).toEqual([]);
    expect(doc.templates.map((t) => [t.templateId, t.h, t.w])).toEqual([[93, 1.5, 4], [2, 1, 2]]);
    expect(doc.bonds[0]).toMatchObject({ type: 'single', from: { anchor: [0, 0.5] }, to: { anchor: [0, -0.5] } });
    const byNode = Object.fromEntries(doc.labels.map((l) => [l.node, l]));
    expect(byNode.t1).toMatchObject({ key: 'ym6gft', offset: [2.25, 0.5], runs: [{ text: 'A-20' }, { text: '3', sub: true }] });
    expect(byNode.t2).toMatchObject({ offset: [1.25, 0], runs: [{ text: '10% PtPd' }] });
  });

  it('a SurfaceChemistry block that does not fit the CTAB is ignored with a warning (legacy blocks used)', () => {
    for (const bad of ['not json', '{"v":2,"shapes":[{"atom":0,"template":93,"h":1,"w":3}],"bonds":[]}', '{"v":3,"shapes":[],"bonds":[]}']) {
      const { doc, warnings } = read(fixture('sample731.mol').replace('$$$$', `> <SurfaceChemistry>\n${bad}\n$$$$`));
      expect(doc.templates.map((t) => t.templateId)).toEqual([93, 2]);
      expect(doc.labels).toHaveLength(2);
      expect(warnings.some((w) => /SurfaceChemistry/.test(w))).toBe(true);
    }
  });

  it('old files with SurfaceEditorLayout (v1) still read', () => {
    const { doc, warnings } = read(fixture('layout_v1.mol'));
    expect(warnings).toEqual([]);
    expect(doc.bonds[0].from.anchor).toEqual([0, 0.5]);
    expect(doc.labels.map((l) => l.offset)).toEqual([[1.9, 0], [1.4, 0]]);
  });

  it('layout with wrong shape keeps the drawing', () => {
    for (const layout of ['{"bonds":5}', '{"labels":5}', '[1,2]', '{"bonds":[5,[0,"x",null],[0,[1,"a"],[0,0]]],"labels":[7,[0,[null,1]],["a",[1,1]]]}']) {
      const r = read(fixture('sample731.mol').replace('$$$$', `> <SurfaceEditorLayout>\n${layout}\n$$$$`));
      expect(r.doc.templates).toHaveLength(2);
      expect(r.doc.bonds).toHaveLength(1);
      expect(r.doc.labels).toHaveLength(2);
      expect(r.doc.bonds[0].from.anchor).toEqual([0, 0]);
      expect(r.doc.labels.find((l) => l.node === 't1')!.offset).toEqual([1.75, 0]);
      if (!layout.startsWith('{"bonds":[')) expect(r.warnings.length).toBeGreaterThan(0);
    }
  });

  it('reads with the default id generator when crypto.randomUUID is unavailable', () => {
    vi.stubGlobal('crypto', {});
    try {
      const { doc } = readMolfile(fixture('sample731.mol'), catalog);
      expect(doc.templates).toHaveLength(2);
      expect(new Set(doc.templates.map((t) => t.id)).size).toBe(2);
    } finally { vi.unstubAllGlobals(); }
  });

  it('bad layout JSON is ignored with a warning', () => {
    const text = fixture('sample731.mol').replace('$$$$', '> <SurfaceEditorLayout>\n{not json\n$$$$');
    const r = read(text);
    expect(r.doc.templates).toHaveLength(2);
    expect(r.warnings.length).toBeGreaterThan(0);
  });
});

const node = (n: number, templateId: number, x: number, y: number): TemplateNode => {
  const s = catalog.byId.get(templateId)!;
  return { id: `t${n}`, templateId, x, y, w: s.w, h: s.h };
};
function roundTripDoc(types: typeof BOND_TYPES): Doc {
  const templates = [node(1, 93, 18.975, -7.3), node(2, 2, 19.525, -3.4), node(3, 95, 0, 0), node(4, 96, -4.5, 2.25)];
  return {
    templates,
    bonds: types.map((b, i) => ({
      id: `b${i + 1}`, type: b.type,
      from: { node: `t${(i % 4) + 1}`, anchor: [0.5 * (i % 3), -0.25] as [number, number] },
      to: { node: `t${((i + 1) % 4) + 1}`, anchor: [-0.5, 0.125 * i] as [number, number] },
    })),
    labels: [
      { id: 'l1', node: 't1', offset: [1.9, 0.5], runs: [{ text: 'Al' }, { text: '2', sub: true }, { text: 'O' }, { text: '3', sub: true }], key: 'k3f9a1' },
      { id: 'l2', node: 't2', offset: [1.4, -0.75], runs: [{ text: 'Pt#2 µ', bold: true }, { text: 'x', sup: true }, { text: ' z', italic: true, underline: true }], key: 'p7c2d0' },
    ],
  };
}

describe('round trip', () => {
  it('write→read round-trip deep-equals for a doc using all 14 bond types, sub/sup labels, anchors and offsets', () => {
    const doc = roundTripDoc(BOND_TYPES);
    const text = writeMolfile(doc);
    expect(text).toContain('V3000');
    const r = read(text);
    expect(r.warnings).toEqual([]);
    expect(r.doc).toEqual(doc);
  });

  it('V2000 write→read round-trip', () => {
    const doc = roundTripDoc(BOND_TYPES.filter((b) => !b.needsV3000));
    const text = writeMolfile(doc);
    expect(text).toContain('V2000');
    expect(read(text).doc).toEqual(doc);
  });

  it('fromNative(toNative(doc)) deep-equals doc', () => {
    const doc = roundTripDoc(BOND_TYPES);
    const native = toNative(doc);
    expect(native).toMatchObject({ format: 'surface-chemistry-editor', version: 1 });
    expect(fromNative(JSON.parse(JSON.stringify(native)))).toEqual(doc);
  });

  it('fromNative rejects other formats', () => {
    expect(() => fromNative({ format: 'x', version: 1 })).toThrow('Unsupported format');
    expect(() => fromNative({ format: 'surface-chemistry-editor', version: 2 })).toThrow('Unsupported format');
    expect(() => fromNative(null)).toThrow('Unsupported format');
  });
});
