import { describe, it, expect } from 'vitest';
import { implicitH, isElement } from '../../src/model/elements';

describe('isElement', () => {
  it('knows the 118 elements plus D and T', () => {
    for (const s of ['H', 'He', 'C', 'Cl', 'Og', 'Ts', 'Fl', 'Lv', 'U', 'D', 'T']) expect(isElement(s)).toBe(true);
  });
  it('rejects query and placeholder symbols', () => {
    for (const s of ['', 'L', 'LP', 'A', 'R#', 'Q', '*', 'Xx', 'cl', 'CL', 'Uue']) expect(isElement(s)).toBe(false);
  });
  it('counts implicit H by element, charge and valences used (the full grid is in atomMarks.test.ts)', () => {
    for (const [s, n] of Object.entries({ H: 1, B: 3, C: 4, N: 3, O: 2, F: 1, Si: 4, P: 3, S: 2, Cl: 1, Br: 1, I: 1 })) expect([s, implicitH(s, 0, 0)]).toEqual([s, n]);
    expect([implicitH('Cl', -1, 0), implicitH('Fe', 0, 0), implicitH('C', 0, 9), implicitH('R#', 0, 0)]).toEqual([0, 0, 0, 0]);
  });
});
