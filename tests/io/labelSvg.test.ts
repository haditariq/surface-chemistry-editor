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
  it('maps sub and sup with a smaller font', () => {
    const [s, p] = labelSvgParts([{ text: '2', sub: true }, { text: '3', sup: true }]);
    expect(s.attrs).toEqual({ 'baseline-shift': 'sub', 'font-size': '10px' });
    expect(p.attrs).toEqual({ 'baseline-shift': 'super', 'font-size': '10px' });
  });
  it('scales sub/sup size by k', () => {
    expect(labelSvgParts([{ text: '2', sub: true }], 2)[0].attrs['font-size']).toBe('20px');
  });
});

import { toJsxAttrs } from '../../src/io/labelSvg';
describe('toJsxAttrs', () => {
  it('camelCases kebab names', () => {
    expect(toJsxAttrs({ 'baseline-shift': 'sub', 'font-size': '10px' })).toEqual({ baselineShift: 'sub', fontSize: '10px' });
  });
});
