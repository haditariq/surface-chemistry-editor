import { SGROUP_TEXT_SCALE } from '../geometry/sgroupDrawing';
import type { SGroupDrawing } from '../geometry/sgroupDrawing';
import type { Vec } from '../model/types';
import { PrimView } from './BondView';

/** Atom label font size in screen px at 100% zoom (as in MoleculeView). */
const LABEL_PX = 13;

/** The brackets, labels and data of the S-groups (see sgroupDrawings), drawn as the SVG export draws them. */
export function SGroupView({ drawings, scale, toScreen }: { drawings: SGroupDrawing[]; scale: number; toScreen(p: Vec): Vec }) {
  const k = scale / 40;
  return (
    <g data-layer="sgroups" pointerEvents="none">
      {drawings.map((d) => (
        <g key={d.group} data-sgroup={d.group}>
          {d.brackets.map((pts, i) => (
            <g key={i} data-sgroup-bracket="">
              <PrimView prim={{ kind: 'polyline', pts }} scale={scale} toScreen={toScreen} colour="#000000" />
            </g>
          ))}
          {d.texts.map((t, i) => {
            const [x, y] = toScreen(t.at);
            return (
              <text key={`t${i}`} data-sgroup-text={t.kind} x={x} y={y} fontFamily="Arial" fontSize={LABEL_PX * SGROUP_TEXT_SCALE * k}
                dominantBaseline="central" fill="#000000">{t.text}</text>
            );
          })}
        </g>
      ))}
    </g>
  );
}
