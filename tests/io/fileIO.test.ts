import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { parseCatalog } from '../../src/catalog/catalog';
import { parseAny, serialize, mergeDocs } from '../../src/io/fileIO';
import { readMolfile } from '../../src/io/molfileReader';
import { fromNative } from '../../src/io/nativeFormat';
import { writeMolfile } from '../../src/io/molfileWriter';
import { createHistory, commit, undo } from '../../src/model/history';
import { reduce } from '../../src/model/reducer';
import type { Doc } from '../../src/model/types';

const catalog = parseCatalog(JSON.parse(readFileSync('public/catalog/surfaceChemistryShapes.json', 'utf8')), './');
const sample = readFileSync('tests/fixtures/sample731.mol', 'utf8');
const ctx = { catalog, svgText: new Map<number, string>() };
const seq = () => { let n = 0; return (p: string) => `${p}m${++n}`; };
const load = () => { const r = parseAny(sample, catalog); if ('error' in r) throw new Error(r.error); return r.doc; };

describe('serialize', () => {
  it('molfile uses writeMolfile and notes V2000', () => {
    const doc = load();
    const out = serialize(doc, 'mol', ctx);
    expect(out.text).toBe(writeMolfile(doc));
    expect(out).toMatchObject({ ext: 'mol', note: 'V2000' });
  });
  it('note is V3000 when a dative bond exists', () => {
    const doc = load();
    doc.bonds = doc.bonds.length ? doc.bonds.map((b) => ({ ...b, type: 'dative' as const })) : [{ id: 'b', type: 'dative', from: { node: doc.templates[0].id, anchor: [0, 0] }, to: { node: doc.templates[1].id, anchor: [0, 0] } }];
    expect(serialize(doc, 'mol', ctx).note).toBe('V3000');
  });
  it('json is pretty native and round-trips', () => {
    const doc = load();
    const out = serialize(doc, 'json', ctx);
    expect(out.ext).toBe('json');
    expect(out.text).toContain('\n  ');
    expect(fromNative(JSON.parse(out.text))).toEqual(doc);
  });
  it('svg carries the title', () => {
    const out = serialize(load(), 'svg', ctx);
    expect(out).toMatchObject({ ext: 'svg', mime: 'image/svg+xml' });
    expect(out.text).toContain('<title>epam-ketcher-ssc</title>');
  });
});

describe('parseAny', () => {
  it('reads sample731 as mol', () => {
    const r = parseAny(sample, catalog);
    expect('error' in r).toBe(false);
    if (!('error' in r)) { expect(r.kind).toBe('mol'); expect(r.doc.templates).toHaveLength(2); }
  });
  it('reads native json', () => {
    const doc = load();
    const r = parseAny(serialize(doc, 'json', ctx).text, catalog);
    expect(r).toMatchObject({ kind: 'json', doc });
  });
  it('garbage gives an error', () => {
    expect('error' in parseAny('hello world', catalog)).toBe(true);
    expect('error' in parseAny('', catalog)).toBe(true);
    expect('error' in parseAny('{"a":1}', catalog)).toBe(true);
    expect('error' in parseAny('{ broken', catalog)).toBe(true);
  });
  it('refuses a molfile with real atoms instead of turning them into beads', () => {
    const r = parseAny(readFileSync('tests/fixtures/mixed_atoms_v3000.mol', 'utf8'), catalog);
    expect('error' in r).toBe(true);
    if ('error' in r) expect(r.error).toMatch(/atoms.*Ketcher/);
  });
  it('sdf with two records takes the first', () => {
    const r = parseAny(`${sample.trimEnd()}\n$$$$\n${sample.trimEnd()}\n$$$$\n`, catalog);
    expect('error' in r).toBe(false);
    if (!('error' in r)) expect(r.doc.templates).toHaveLength(2);
  });
});

describe('mergeDocs', () => {
  const base = load();
  const incoming = readMolfile(sample, catalog).doc;
  const merged = mergeDocs(base, incoming, seq());
  const ids = (d: Doc) => [...d.templates, ...d.bonds, ...d.labels].map((x) => x.id);
  const box = (ts: Doc['templates']) => ({ x0: Math.min(...ts.map((t) => t.x - t.w / 2)), x1: Math.max(...ts.map((t) => t.x + t.w / 2)) });

  it('keeps base, adds incoming, ids unique', () => {
    expect(merged.templates).toHaveLength(base.templates.length + incoming.templates.length);
    expect(new Set(ids(merged)).size).toBe(ids(merged).length);
    expect(merged.templates.slice(0, base.templates.length)).toEqual(base.templates);
  });
  it('references stay intact', () => {
    const nodes = new Set(merged.templates.map((t) => t.id));
    for (const b of merged.bonds) { expect(nodes.has(b.from.node)).toBe(true); expect(nodes.has(b.to.node)).toBe(true); }
    for (const l of merged.labels) expect(nodes.has(l.node)).toBe(true);
  });
  it('places incoming right of base with a gap of 1', () => {
    const nb = base.templates.length;
    const a = box(merged.templates.slice(0, nb)); const b = box(merged.templates.slice(nb));
    expect(b.x0 - a.x1).toBeCloseTo(1, 6);
  });
  it('labels follow their shapes', () => {
    const doc: Doc = { templates: [{ id: 'a', templateId: 1, x: 0, y: 0, w: 2, h: 1 }], bonds: [], labels: [{ id: 'l', node: 'a', offset: [1.25, 0], runs: [{ text: 'Pt' }] }] };
    const m = mergeDocs(doc, doc, seq());
    const t = m.templates[1]; const l = m.labels[1];
    expect(l.node).toBe(t.id);
    expect(l.offset).toEqual([1.25, 0]);
    expect(t.x).toBeCloseTo(3, 6);
  });
  it('merge into an empty doc does not shift', () => {
    const m = mergeDocs({ templates: [], bonds: [], labels: [] }, incoming, seq());
    expect(m.templates.map((t) => [t.x, t.y])).toEqual(incoming.templates.map((t) => [t.x, t.y]));
  });
  it('reducing the same merge action twice gives deep-equal docs', () => {
    const action = { type: 'merge' as const, merged: mergeDocs(base, incoming, seq()) };
    expect(reduce(base, action)).toEqual(reduce(base, action));
  });
  it('merge action is one undo step', () => {
    let h = createHistory(base);
    h = commit(h, reduce(h.present, { type: 'merge', merged: mergeDocs(h.present, incoming, seq()) }));
    expect(h.present.templates).toHaveLength(4);
    h = undo(h);
    expect(h.present).toBe(base);
  });
});
