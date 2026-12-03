import type { Prim } from '../geometry/bondShapes';
import { atomLabelParts } from '../geometry/moleculeDrawing';
import type { AtomLabel } from '../geometry/moleculeDrawing';
import type { Molecule, Vec } from '../model/types';
import { PrimView } from './BondView';
import { MOLECULE_SELECTED } from './highlights';

/** Atom label font size in screen px at 100% zoom. */
const LABEL_PX = 13;

/**
 * A locked molecule from a mixed molfile: its atom–atom bonds and atom labels (from moleculeDrawing).
 * When selected, the bonds are redrawn under it in the selection green.
 */
export function MoleculeView({ molecule, drawing, scale, toScreen, selected }: {
  molecule: Molecule; drawing: { prims: Prim[]; labels: AtomLabel[] }; scale: number; toScreen(p: Vec): Vec; selected: boolean;
}) {
  const k = scale / 40;
  return (
    <g data-molecule={molecule.id}>
      <title>Locked molecule — edit it in Ketcher</title>
      {selected && (
        <g data-testid="selected-molecule" opacity={MOLECULE_SELECTED.opacity} pointerEvents="none">
          {drawing.prims.map((p, i) => <PrimView key={i} prim={p} scale={scale} toScreen={toScreen}
            colour={MOLECULE_SELECTED.colour} strokePx={MOLECULE_SELECTED.strokePx} />)}
          {molecule.atoms.map((a) => {
            const [cx, cy] = toScreen([a.x, a.y]);
            return <circle key={a.id} cx={cx} cy={cy} r={MOLECULE_SELECTED.atomRadius * scale} fill={MOLECULE_SELECTED.colour} />;
          })}
        </g>
      )}
      {drawing.prims.map((p, i) => <PrimView key={i} prim={p} scale={scale} toScreen={toScreen} colour="#000000" />)}
      {drawing.labels.map((l) => {
        const [x, y] = toScreen(l.at);
        return (
          <text key={l.atom} data-atom={l.atom} x={x} y={y} fontFamily="Arial" fontSize={LABEL_PX * k}
            textAnchor="middle" dominantBaseline="central" fill="#000000">
            {atomLabelParts(l).map((p, i) => (p.small || p.dy
              ? <tspan key={i} fontSize={p.small ? '70%' : undefined} dy={p.dy}>{p.text}</tspan>
              : p.text))}
          </text>
        );
      })}
    </g>
  );
}
