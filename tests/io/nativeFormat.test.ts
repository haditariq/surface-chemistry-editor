import { describe, it, expect } from 'vitest';
import { fromNative, toNative } from '../../src/io/nativeFormat';
import { mixedDoc } from '../model/mixedDoc';

describe('native format with molecules', () => {
  const doc = mixedDoc();
  it('native format round-trips molecules and rejects a bond to a missing atom', () => {
    expect(fromNative(toNative(doc))).toEqual(doc);
    const bad = toNative(doc); bad.molecules![0].bonds[0].b = 'nope';
    expect(() => fromNative(bad)).toThrow('Unsupported format');
  });
  it('writes version 2 and keeps source and sdExtra', () => {
    const full = { ...doc, source: { version: 3000 as const }, sdExtra: ['> <NAME>', 'x'] };
    const native = toNative(full);
    expect(native.version).toBe(2);
    expect(fromNative(JSON.parse(JSON.stringify(native)))).toEqual(full);
  });
  it('keeps the chiral flag and rejects anything but 0 or 1', () => {
    const full = { ...doc, source: { version: 2000 as const, chiral: 1 as const } };
    expect(fromNative(JSON.parse(JSON.stringify(toNative(full))))).toEqual(full);
    for (const chiral of [2, '1', true]) {
      const n = JSON.parse(JSON.stringify(toNative(full)));
      n.source.chiral = chiral;
      expect(() => fromNative(n)).toThrow('Unsupported format');
    }
  });
  it('still accepts version 1 input', () => {
    const v1 = { format: 'surface-chemistry-editor', version: 1, templates: doc.templates, bonds: [], labels: [] };
    expect(fromNative(v1)).toEqual({ templates: doc.templates, bonds: [], labels: [] });
  });
  it('rejects an atom with an empty symbol or a non-integer charge', () => {
    for (const bad of [{ symbol: '' }, { symbol: 7 }, { charge: 0.5 }, { charge: 'x' }]) {
      const n = JSON.parse(JSON.stringify(toNative(doc)));
      Object.assign(n.molecules[0].atoms[0], bad);
      expect(() => fromNative(n)).toThrow('Unsupported format');
    }
  });
  it('rejects malformed molecule fields', () => {
    const cases: ((n: ReturnType<typeof toNative>) => void)[] = [
      (n) => { (n.molecules![0] as { id: unknown }).id = 5; },
      (n) => { n.molecules![0].atoms[0].x = NaN; },
      (n) => { (n.molecules![0].atoms[0] as { z: unknown }).z = '0'; },
      (n) => { n.molecules![0].atoms[0].src = 1.5; },
      (n) => { (n.molecules![0].atoms[0] as { tail: unknown }).tail = null; },
      (n) => { n.molecules![0].bonds[0].code = 1.2; },
      (n) => { n.molecules![0].bonds[0].stereo = Infinity; },
      (n) => { n.molecules![0].props = [{ kind: 'CHG', atom: 'nope', value: 1 }]; },
      (n) => { (n as { molecules: unknown }).molecules = {}; },
    ];
    for (const mutate of cases) {
      const n = JSON.parse(JSON.stringify(toNative(doc)));
      mutate(n);
      expect(() => fromNative(n)).toThrow('Unsupported format');
    }
  });
});

describe('native format props', () => {
  it('rejects a prop with an unknown kind or a non-integer value', () => {
    const doc = mixedDoc();
    const atom = doc.molecules![0].atoms[0].id;
    for (const p of [{ kind: 'MASS', atom, value: 1 }, { kind: 'CHG', atom, value: 0.5 }, { kind: 'ISO', atom, value: '13' }]) {
      const n = JSON.parse(JSON.stringify(toNative(doc)));
      n.molecules[0].props = [p];
      expect(() => fromNative(n)).toThrow('Unsupported format');
    }
  });
});
