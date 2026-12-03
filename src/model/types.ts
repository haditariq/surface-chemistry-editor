export type Vec = [number, number];

export type BondType =
  | 'single' | 'double' | 'triple' | 'singleUp' | 'singleDown' | 'singleUpDown' | 'doubleCisTrans'
  | 'any' | 'aromatic' | 'singleDouble' | 'singleAromatic' | 'doubleAromatic' | 'dative' | 'hydrogen';

/** src = 0-based atom index in the source file (absent for items made in the editor). */
export interface TemplateNode { id: string; templateId: number; x: number; y: number; w: number; h: number; src?: number }
/** node is a shape id or an atom id; anchor is relative to the node centre and always [0, 0] on an atom. */
export interface BondEnd { node: string; anchor: Vec }
/** src = 0-based bond index in the source file. */
export interface Bond { id: string; type: BondType; from: BondEnd; to: BondEnd; src?: number }
export interface TextRun { text: string; bold?: true; italic?: true; underline?: true; sub?: true; sup?: true }
/** offset = left-middle point relative to the node centre; key = Draft block key to preserve */
export interface Label { id: string; node: string; offset: Vec; runs: TextRun[]; key?: string }
/**
 * A real atom from a mixed molfile. src = 0-based atom index in the source file (absent on atoms added by
 * a merge, which are new); tail = the untouched rest of the source line. charge is for display only:
 * writing uses tail and the molecule's props. alias = the text of its V2000 `A  ` lines, which can be empty.
 */
export interface MolAtom {
  id: string; symbol: string; x: number; y: number; z: number; charge: number; src?: number; tail: string; alias?: string;
  list?: AtomList; smarts?: string; order?: AttachmentOrder[];
}
/** A V2000 atom list (`M  ALS`, on an atom whose symbol is L): one of the elements, or with not, none of them. */
export interface AtomList { not: boolean; symbols: string[] }
/** One entry of a V3000 ATTCHORD list: the neighbour atom and the name of its attachment point. */
export interface AttachmentOrder { atom: string; name: string }
/**
 * An atom–atom bond. code/stereo = raw V2000 type and stereo, or V3000 type and CFG; src = 0-based bond index (absent when merged).
 * ends = the atoms of a V3000 ENDPTS list (a bond to one of several atoms).
 */
export interface MolBond { id: string; a: string; b: string; code: number; stereo: number; src?: number; tail: string; ends?: string[] }
/**
 * A V2000 property line entry of one atom: charge, radical, isotope, the query properties (ring bond count,
 * substitution count, unsaturation), an attachment point, or an R-group number (only on a locked R#).
 */
export type MolProp = { kind: 'CHG' | 'RAD' | 'ISO' | 'RBC' | 'SUB' | 'UNS' | 'APO' | 'RGP'; atom: string; value: number };
export interface Molecule { id: string; atoms: MolAtom[]; bonds: MolBond[]; props: MolProp[] }
/**
 * A V3000 enhanced stereo group (MDLV30/STEABS, STERACn, STERELn); group = n, absent on ABS. An atom is in at
 * most one group. A group can span molecules, so groups belong to the doc.
 */
export interface StereoGroup { kind: 'ABS' | 'RAC' | 'REL'; group?: number; atoms: string[] }
/** One entry of an S-group. tag = its V2000 tag or V3000 key, which decides the other fields (see SGROUP_FIELDS). */
export interface SGroupField<R = string> { tag: string; atoms?: R[]; bonds?: R[]; parent?: R; at?: number[]; text?: string }
/**
 * An S-group: a polymer or repeated unit, an abbreviation, data, and so on. All its atoms, and those of its parent,
 * are in one molecule. bonds can name Doc.bonds too. ext = the number other programs show. Fields keep their order.
 */
export interface SGroup<R = string> { id: R; type: string; ext?: number; fields: SGroupField<R>[] }
/** A V3000 LINKNODE row: the atoms are pairs of an inner and an outer atom, all of one molecule. */
export interface LinkNode { min: number; max: number; atoms: string[] }
/** CTAB version and chiral flag of the file the molecules came from (V2000 counts cols 13–15, V3000 COUNTS 5th field). */
export interface DocSource { version: 2000 | 3000; chiral?: 0 | 1 }
/** Doc.bonds holds shape–shape and shape–atom bonds; atom–atom bonds live in Molecule.bonds. */
export interface Doc {
  templates: TemplateNode[]; bonds: Bond[]; labels: Label[];
  molecules?: Molecule[]; stereo?: StereoGroup[]; sgroups?: SGroup[]; links?: LinkNode[]; source?: DocSource; sdExtra?: string[];
}

export const EMPTY_DOC: Doc = { templates: [], bonds: [], labels: [] };

/** Nothing drawn: no shapes and no molecules (bonds and labels always hang off one of those). */
export const isDocEmpty = (doc: Doc): boolean => doc.templates.length === 0 && !doc.molecules?.length;

export type Selection = { nodes: string[]; bonds: string[]; labels: string[]; molecules: string[] };
export const EMPTY_SELECTION: Selection = { nodes: [], bonds: [], labels: [], molecules: [] };

export function defaultLabelOffset(node: TemplateNode): Vec {
  return [node.w / 2 + 0.25, 0];
}
