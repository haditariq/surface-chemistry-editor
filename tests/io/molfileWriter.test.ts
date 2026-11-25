import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { writeMolfile } from '../../src/io/molfileWriter';
import type { Bond, BondType, Doc, Label, TemplateNode } from '../../src/model/types';

const node = (id: string, templateId: number, x: number, y: number, w: number, h: number): TemplateNode =>
  ({ id, templateId, x, y, w, h });
const bond = (type: BondType, a = 'a', b = 'b', fa: [number, number] = [0, 0], fb: [number, number] = [0, 0]): Bond =>
  ({ id: 'bd', type, from: { node: a, anchor: fa }, to: { node: b, anchor: fb } });

const two = (bonds: Bond[], labels: Label[] = []): Doc => ({
  templates: [node('a', 93, 18.975, -7.3, 3, 1), node('b', 2, 19.525, -3.4, 2, 1)],
  bonds, labels,
});

describe('writeMolfile', () => {
  it('sample-731 doc writes expected text', () => {
    const doc = two(
      [bond('single', 'a', 'b', [0, 0.5], [0, -0.5])],
      [
        { id: 'l1', node: 'a', offset: [1.9, 0], runs: [{ text: 'A-2o4' }], key: 'k3f9a1' },
        { id: 'l2', node: 'b', offset: [1.4, 0], runs: [{ text: '10% PtPd' }], key: 'p7c2d0' },
      ],
    );
    const expected = readFileSync('tests/fixtures/sample731.expected.mol', 'utf8');
    expect(writeMolfile(doc)).toBe(expected);
  });

  it('atoms are always R#', () => {
    const lines = writeMolfile(two([])).split('\n');
    expect(lines[4]).toBe('   18.9750   -7.3000    0.0000 R#   0  0  0  0  0  0  0  0  0  0  0  0');
    expect(lines.filter((l) => /^\s+-?\d+\.\d{4}/.test(l)).every((l) => l.includes(' R# '))).toBe(true);
  });

  it('dative bond switches to V3000', () => {
    const out = writeMolfile(two([bond('dative')]));
    expect(out).toContain('999 V3000');
    expect(out).toContain('M  V30 BEGIN CTAB');
    expect(out).toContain('M  V30 COUNTS 2 1 0 0 0');
    expect(out).toContain('M  V30 1 R# 18.9750 -7.3000 0 0');
    expect(out).toContain('M  V30 1 9 1 2');
    expect(out).toContain('M  V30 END CTAB');
    expect(out).not.toContain('V2000');
  });

  it('V3000 writes CFG for wedge bonds only when a V3000 bond forces it', () => {
    const out = writeMolfile(two([bond('hydrogen'), { ...bond('singleDown'), id: 'x' }]));
    expect(out).toContain('M  V30 1 10 1 2');
    expect(out).toContain('M  V30 2 1 1 2 CFG=3');
  });

  it('singleDown writes stereo 6 in V2000', () => {
    const out = writeMolfile(two([bond('singleDown')]));
    expect(out).toContain('  1  2  1  6  0  0  0');
    expect(out).toContain('V2000');
  });

  it('no labels → no TextNode block', () => {
    const out = writeMolfile(two([bond('single')]));
    expect(out).not.toContain('<TextNode>');
    expect(out).not.toContain('<SurfaceEditorLayout>');
  });

  it('writes labels with # and unicode on one line', () => {
    const doc = two([], [{ id: 'l1', node: 'a', offset: [1, 0], runs: [{ text: 'Pt#2 Al₂O₃' }], key: 'abc123' }]);
    const out = writeMolfile(doc);
    const lines = out.split('\n');
    const start = lines.indexOf('> <TextNode>');
    const end = lines.indexOf('> </TextNode>');
    expect(end - start - 1).toBe(1);
    const [idx, key, tid, ...rest] = lines[start + 1].split('#');
    expect([idx, key, tid]).toEqual(['0', 'abc123', 't_93_0']);
    expect(JSON.parse(rest.join('#')).blocks[0].text).toBe('Pt#2 Al₂O₃');
  });

  it('derives a deterministic 6 char key when label.key is absent', () => {
    const doc = two([], [{ id: 'l-1', node: 'a', offset: [1, 0], runs: [{ text: 'x' }] }]);
    const a = writeMolfile(doc);
    expect(writeMolfile(doc)).toBe(a);
    expect(a).toMatch(/\n0#[a-z0-9]{6}#t_93_0#/);
  });

  it('writes one SurfaceChemistry JSON line, rounded without -0, and no SurfaceEditorLayout', () => {
    const out = writeMolfile(two([bond('single', 'a', 'b', [0.123456, -0], [0, 0])]));
    const lines = out.split('\n');
    const at = lines.indexOf('> <SurfaceChemistry>');
    expect(at).toBeGreaterThan(lines.indexOf('M  END'));
    expect(lines[at + 2]).toBe('$$$$');
    expect(JSON.parse(lines[at + 1])).toEqual({
      v: 2,
      shapes: [{ atom: 0, template: 93, h: 1, w: 3 }, { atom: 1, template: 2, h: 1, w: 2 }],
      bonds: [{ bond: 0, type: 'single', from: [0.1235, 0], to: [0, 0] }],
    });
    expect(out).not.toContain('SurfaceEditorLayout');
  });

  it('SurfaceChemistry labels are plain text, with runs only when formatted', () => {
    const out = writeMolfile(two([], [
      { id: 'l1', node: 'a', offset: [1.75, 0], runs: [{ text: 'A-20' }, { text: '3', sub: true }], key: 'ym6gft' },
      { id: 'l2', node: 'b', offset: [1.25, 0], runs: [{ text: '10% PtPd' }], key: '0dk70p' },
    ]));
    const block = JSON.parse(out.split('\n')[out.split('\n').indexOf('> <SurfaceChemistry>') + 1]);
    expect(block.shapes[0].label).toEqual({ text: 'A-203', runs: [{ t: 'A-20' }, { t: '3', sub: true }], key: 'ym6gft', dx: 1.75, dy: 0 });
    expect(block.shapes[1].label).toEqual({ text: '10% PtPd', key: '0dk70p', dx: 1.25, dy: 0 });
  });

  it('legacy blocks stay exactly as Ketcher reads them', () => {
    const out = writeMolfile(two([bond('single', 'a', 'b')], [
      { id: 'l1', node: 'a', offset: [1.9, 0], runs: [{ text: 'A-2o4' }], key: 'k3f9a1' },
    ]));
    expect(out).toContain('> <PolymersList>\n0/93/1.00-3.00 1/2/1.00-2.00\n> <TextNode>\n0#k3f9a1#t_93_0#{"blocks":[{"key":"k3f9a1","text":"A-2o4"');
    expect(out).toContain('> </TextNode>\n> <SurfaceChemistry>\n');
  });

  it('empty doc writes valid empty molfile', () => {
    expect(writeMolfile({ templates: [], bonds: [], labels: [] })).toBe(
      '\nSurfaceChemistryEditor 1.0\n\n  0  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n$$$$\n',
    );
  });
});
