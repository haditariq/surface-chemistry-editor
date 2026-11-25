import { bondPrimitives } from '../geometry/bondShapes';
import type { Prim } from '../geometry/bondShapes';
import type { Bond, Vec } from '../model/types';

export function BondView({ bond, seg, scale, toScreen, colour: override }: {
  bond: Bond; seg: [Vec, Vec]; scale: number; toScreen(p: Vec): Vec; colour?: string;
}) {
  const colour = override ?? '#000000'; // selection is shown by the highlight capsule under the line
  const pt = (p: Vec) => toScreen(p).join(',');
  const common = { stroke: colour, strokeWidth: 2 * scale / 40, strokeLinecap: 'round', strokeLinejoin: 'round', fill: 'none' } as const;
  const prims = bondPrimitives(bond.type, seg[0], seg[1]);
  const render = (p: Prim, i: number) => {
    switch (p.kind) {
      case 'line': {
        const a = toScreen(p.a); const b = toScreen(p.b);
        return <line key={i} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} {...common}
          {...(p.dash ? { strokeDasharray: p.dash.map((d) => d * scale).join(' ') } : {})} />;
      }
      case 'polygon': return <polygon key={i} points={p.pts.map(pt).join(' ')} {...common} fill={colour} />;
      case 'polyline': return <polyline key={i} points={p.pts.map(pt).join(' ')} {...common} />;
    }
  };
  return <g data-bond={bond.id}>{prims.map(render)}</g>;
}
