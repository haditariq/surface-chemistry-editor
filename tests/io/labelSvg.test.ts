import { describe, it, expect } from 'vitest';
import { labelSvgParts } from '../../src/io/labelSvg';

describe('labelSvgParts', () => {
  it('plain run has no attributes', () => {
    expect(labelSvgParts([{ text: 'Pt' }])).toEqual([{ text: 'Pt', attrs: {} }]);
  });
  it('maps bold, italic and underline', () => {
    expect(labelSvgParts([{ text: 'a', bold: true, italic: true, underline: true }])[0].attrs).toEqual({
      'font-weight': '700', 'font-style': 'italic', 'text-decoration': 'underline',
    });
  });
  // dy, not baseline-shift: Firefox ignores baseline-shift. Sub sits 0.3em of the 10px font down, sup 0.6em up.
  it('maps sub and sup with a smaller font and a dy shift relative to the previous run', () => {
    const [s, p] = labelSvgParts([{ text: '2', sub: true }, { text: '3', sup: true }]);
    expect(s.attrs).toEqual({ dy: '3', 'font-size': '10px' });
    expect(p.attrs).toEqual({ dy: '-9', 'font-size': '10px' });
  });
  it('resets the baseline for normal text after a sub or sup', () => {
    const parts = labelSvgParts([{ text: 'CO' }, { text: '2', sub: true }, { text: ' on ' }, { text: '+', sup: true }, { text: 'x' }]);
    expect(parts.map((p) => p.attrs.dy)).toEqual([undefined, '3', '-3', '-6', '6']);
    // the shifts sum to zero after each normal run
    const after = (n: number) => parts.slice(0, n).reduce((y, p) => y + Number(p.attrs.dy ?? 0), 0);
    expect([after(3), after(5)]).toEqual([0, 0]);
    expect(parts[2].attrs).toEqual({ dy: '-3' });
  });
  it('two sub runs in a row share one baseline', () => {
    expect(labelSvgParts([{ text: '1', sub: true }, { text: '2', sub: true, bold: true }]).map((p) => p.attrs.dy)).toEqual(['3', undefined]);
  });
  // A browser ignores dy on a tspan without characters, so an empty run must not move the baseline.
  it.each([
    ['start', [{ text: '', sub: true as const }, { text: 'a' }, { text: 'b' }]],
    ['start, before a sup', [{ text: '', sup: true as const }, { text: '2', sup: true as const }, { text: 'b' }]],
    ['middle', [{ text: 'a' }, { text: '', sup: true as const }, { text: 'b' }]],
    ['middle, between two subs', [{ text: 'a' }, { text: '1', sub: true as const }, { text: '', sup: true as const }, { text: '2', sub: true as const }, { text: 'b' }]],
    ['middle, an empty normal run', [{ text: '1', sub: true as const }, { text: '' }, { text: 'b' }]],
    ['end', [{ text: 'a' }, { text: '2', sub: true as const }, { text: 'b' }, { text: '', sup: true as const }]],
  ])('an empty run is skipped: %s', (_where, runs) => {
    const parts = labelSvgParts(runs);
    expect(parts.map((p) => p.text)).toEqual(runs.map((r) => r.text).filter(Boolean));
    let y = 0;
    for (const p of parts) {
      y += Number(p.attrs.dy ?? 0);
      if (!p.attrs['font-size']) expect(y).toBe(0); // normal text sits on the label's own baseline
      else expect(y).toBe(runs.find((r) => r.text === p.text && 'sub' in r) ? 3 : -6);
    }
  });
  it('a label of empty runs has no parts', () => {
    expect(labelSvgParts([{ text: '', sub: true }, { text: '' }])).toEqual([]);
  });
  it('scales sub/sup size and shift by k', () => {
    expect(labelSvgParts([{ text: '2', sub: true }], 2)[0].attrs).toEqual({ dy: '6', 'font-size': '20px' });
  });
});

import { toJsxAttrs } from '../../src/io/labelSvg';
describe('toJsxAttrs', () => {
  it('camelCases kebab names', () => {
    expect(toJsxAttrs({ 'baseline-shift': 'sub', 'font-size': '10px' })).toEqual({ baselineShift: 'sub', fontSize: '10px' });
  });
});
