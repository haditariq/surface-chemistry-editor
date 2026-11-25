export type Vec = [number, number];

export type BondType =
  | 'single' | 'double' | 'triple' | 'singleUp' | 'singleDown' | 'singleUpDown' | 'doubleCisTrans'
  | 'any' | 'aromatic' | 'singleDouble' | 'singleAromatic' | 'doubleAromatic' | 'dative' | 'hydrogen';

export interface TemplateNode { id: string; templateId: number; x: number; y: number; w: number; h: number }
/** anchor is relative to the node centre */
export interface BondEnd { node: string; anchor: Vec }
export interface Bond { id: string; type: BondType; from: BondEnd; to: BondEnd }
export interface TextRun { text: string; bold?: true; italic?: true; underline?: true; sub?: true; sup?: true }
/** offset = left-middle point relative to the node centre; key = Draft block key to preserve */
export interface Label { id: string; node: string; offset: Vec; runs: TextRun[]; key?: string }
export interface Doc { templates: TemplateNode[]; bonds: Bond[]; labels: Label[] }

export const EMPTY_DOC: Doc = { templates: [], bonds: [], labels: [] };

export type Selection = { nodes: string[]; bonds: string[]; labels: string[] };
export const EMPTY_SELECTION: Selection = { nodes: [], bonds: [], labels: [] };

export function defaultLabelOffset(node: TemplateNode): Vec {
  return [node.w / 2 + 0.25, 0];
}
