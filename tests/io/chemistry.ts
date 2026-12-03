import { readFileSync } from 'fs';
import { parseCatalog } from '../../src/catalog/catalog';
import { readMolfile } from '../../src/io/molfileReader';

const catalog = parseCatalog(JSON.parse(readFileSync('public/catalog/surfaceChemistryShapes.json', 'utf8')), './');

/** The chemistry of a molfile without coordinates: equal output means the file was written losslessly. */
export function chemistry(text: string): { atoms: string[]; bonds: string[]; props: string[] } {
  const molecules = readMolfile(text, catalog).doc.molecules ?? [];
  const atoms = molecules.flatMap((m) => m.atoms).sort((a, b) => a.src! - b.src!);
  const bonds = molecules.flatMap((m) => m.bonds).sort((a, b) => a.src! - b.src!);
  const symbol = new Map(atoms.map((a) => [a.id, a.symbol]));
  return {
    atoms: atoms.map((a) => `${a.symbol}|${a.charge}|${a.tail}`),
    bonds: bonds.map((b) => `${symbol.get(b.a)}-${symbol.get(b.b)}|${b.code}|${b.stereo}|${b.tail}`),
    props: molecules.flatMap((m) => m.props).map((p) => `${p.kind}|${symbol.get(p.atom)}|${p.value}`),
  };
}
