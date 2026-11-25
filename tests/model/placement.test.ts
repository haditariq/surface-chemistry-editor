import { describe, expect, it } from 'vitest';
import { freeSpot } from '../../src/model/placement';
import { nodeRect } from '../../src/geometry/geometry';
import type { Doc } from '../../src/model/types';

const overlaps = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) => {
  const r = nodeRect({ id: '', templateId: 0, ...a });
  const s = nodeRect({ id: '', templateId: 0, ...b });
  return r.x0 < s.x1 && r.x1 > s.x0 && r.y0 < s.y1 && r.y1 > s.y0;
};
const doc = (...t: Array<[number, number, number, number]>): Doc => ({
  templates: t.map(([x, y, w, h], i) => ({ id: `t${i}`, templateId: 1, x, y, w, h })), bonds: [], labels: [],
});

describe('freeSpot', () => {
  it('returns the centre when nothing is there', () => {
    expect(freeSpot(doc(), [3, 4], 2, 1)).toEqual([3, 4]);
  });
  it('never overlaps an existing shape, and moves in whole units', () => {
    const d = doc([0, 0, 3, 1]);
    const p = freeSpot(d, [0, 0], 3, 1);
    expect(overlaps({ x: p[0], y: p[1], w: 3, h: 1 }, d.templates[0])).toBe(false);
    expect(Number.isInteger(p[0])).toBe(true);
    expect(Number.isInteger(p[1])).toBe(true);
  });
  it('keeps going while spots are taken', () => {
    let d = doc();
    for (let i = 0; i < 6; i++) {
      const p = freeSpot(d, [0, 0], 2, 2);
      for (const t of d.templates) expect(overlaps({ x: p[0], y: p[1], w: 2, h: 2 }, t)).toBe(false);
      d = { ...d, templates: [...d.templates, { id: `n${i}`, templateId: 1, x: p[0], y: p[1], w: 2, h: 2 }] };
    }
  });
  it('touching edges is not an overlap', () => {
    expect(freeSpot(doc([0, 0, 2, 2]), [2, 0], 2, 2)).toEqual([2, 0]);
  });
});
