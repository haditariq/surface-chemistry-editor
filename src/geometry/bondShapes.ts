import type { BondType, Vec } from '../model/types';

export type Prim =
  | { kind: 'line'; a: Vec; b: Vec; dash?: number[] }
  | { kind: 'polygon'; pts: Vec[] }
  | { kind: 'polyline'; pts: Vec[] };

const lerp = (a: Vec, b: Vec, t: number): Vec => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/** Primitives in world units; the renderer maps them to pixels. */
export function bondPrimitives(type: BondType, a: Vec, b: Vec): Prim[] {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy) || 1;
  const u: Vec = [dx / len, dy / len];
  const n: Vec = [-u[1], u[0]];
  const off = (v: Vec, d: number): Vec => [v[0] + n[0] * d, v[1] + n[1] * d];
  const line = (d: number, dash?: number[]): Prim => ({ kind: 'line', a: off(a, d), b: off(b, d), ...(dash ? { dash } : {}) });

  switch (type) {
    case 'single': return [line(0)];
    case 'double': return [line(0.075), line(-0.075)];
    case 'triple': return [line(0), line(0.15), line(-0.15)];
    case 'singleUp': return [{ kind: 'polygon', pts: [a, off(b, 0.125), off(b, -0.125)] }];
    case 'singleDown': {
      const out: Prim[] = [];
      for (let i = 0; i < 7; i++) {
        const t = (i + 1) / 7;
        const c = lerp(a, b, t);
        const h = 0.125 * t;
        out.push({ kind: 'line', a: off(c, h), b: off(c, -h) });
      }
      return out;
    }
    case 'singleUpDown': {
      const pts: Vec[] = [];
      const steps = 6 * 4; // 6 half-periods, 4 samples each
      for (let i = 0; i <= steps; i++) {
        pts.push(off(lerp(a, b, i / steps), 0.08 * Math.sin((i / steps) * 6 * Math.PI)));
      }
      return [{ kind: 'polyline', pts }];
    }
    case 'doubleCisTrans': return [
      { kind: 'line', a: off(a, 0.075), b: off(b, -0.075) },
      { kind: 'line', a: off(a, -0.075), b: off(b, 0.075) },
    ];
    case 'any': return [line(0, [0.1, 0.1])];
    case 'aromatic': return [line(0), line(0.15, [0.1, 0.1])];
    case 'singleDouble': return [line(0), line(0.15, [0.05, 0.1])];
    case 'singleAromatic': return [line(0), line(-0.15, [0.1, 0.1])];
    case 'doubleAromatic': return [line(0.075), line(-0.075), line(0.2, [0.1, 0.1])];
    case 'dative': {
      const base = lerp(b, a, 0.25 / len);
      return [
        { kind: 'line', a, b },
        { kind: 'polygon', pts: [b, off(base, 0.1), off(base, -0.1)] },
      ];
    }
    case 'hydrogen': return [line(0, [0.03, 0.08])];
  }
}
