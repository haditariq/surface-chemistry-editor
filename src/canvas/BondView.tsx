import { bondPrimitives } from '../geometry/bondShapes';
import type { Prim } from '../geometry/bondShapes';
import type { Bond, Vec } from '../model/types';

/** One bond primitive (world units) as SVG, in `colour`; `strokePx` defaults to 2 px at 100% zoom, scaled with it. */
export function PrimView({ prim: p, scale, toScreen, colour, strokePx = 2 * scale / 40 }: {
  prim: Prim; scale: number; toScreen(p: Vec): Vec; colour: string; strokePx?: number;
}) {
  const pt = (v: Vec) => toScreen(v).join(',');
  const common = { stroke: colour, strokeWidth: strokePx, strokeLinecap: 'round', strokeLinejoin: 'round', fill: 'none' } as const;
  switch (p.kind) {
    case 'line': {
      const a = toScreen(p.a); const b = toScreen(p.b);
      return <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} {...common}
        {...(p.dash ? { strokeDasharray: p.dash.map((d) => d * scale).join(' ') } : {})} />;
    }
    case 'polygon': return <polygon points={p.pts.map(pt).join(' ')} {...common} fill={colour} />;
    case 'polyline': return <polyline points={p.pts.map(pt).join(' ')} {...common} />;
  }
}

export function BondView({ bond, seg, scale, toScreen, colour: override }: {
  bond: Bond; seg: [Vec, Vec]; scale: number; toScreen(p: Vec): Vec; colour?: string;
}) {
  const colour = override ?? '#000000'; // selection is shown by the highlight capsule under the line
  const prims = bondPrimitives(bond.type, seg[0], seg[1]);
  return <g data-bond={bond.id}>{prims.map((p, i) => <PrimView key={i} prim={p} scale={scale} toScreen={toScreen} colour={colour} />)}</g>;
}
