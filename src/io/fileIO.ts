import type { Catalog } from '../catalog/catalog';
import type { Doc } from '../model/types';
import { readMolfile } from './molfileReader';
import { writeMolfile } from './molfileWriter';
import { fromNative, toNative } from './nativeFormat';
import { exportSvg } from './svgExport';

export type FileFormat = 'mol' | 'json' | 'svg';

export interface SerializeCtx { catalog: Catalog; svgText: Map<number, string> }

export const FORMAT_LABELS: Record<FileFormat, string> = {
  mol: 'MDL Molfile (.mol)',
  json: 'Surface editor JSON (.json)',
  svg: 'SVG image (.svg)',
};

export function serialize(doc: Doc, format: FileFormat, ctx: SerializeCtx): { text: string; mime: string; ext: string; note?: string } {
  switch (format) {
    case 'mol': {
      const text = writeMolfile(doc);
      return { text, mime: 'chemical/x-mdl-molfile', ext: 'mol', note: /V3000\s*$/m.test(text) ? 'V3000' : 'V2000' };
    }
    case 'json':
      return { text: JSON.stringify(toNative(doc), null, 2), mime: 'application/json', ext: 'json' };
    case 'svg':
      return { text: exportSvg(doc, ctx.svgText), mime: 'image/svg+xml', ext: 'svg' };
  }
}

export type ParseResult = { doc: Doc; warnings: string[]; kind: 'mol' | 'json' } | { error: string };

/** Detects the format from the content; never throws. */
export function parseAny(text: string, catalog: Catalog): ParseResult {
  if (typeof text !== 'string' || text.trim() === '') return { error: 'Nothing to open: the text is empty.' };
  if (text.trimStart().startsWith('{')) {
    try {
      return { doc: fromNative(JSON.parse(text)), warnings: [], kind: 'json' };
    } catch {
      return { error: 'Unrecognised content: not a valid surface editor JSON file.' };
    }
  }
  const { doc, warnings, unsupported, damaged } = readMolfile(text, catalog);
  if (damaged.length > 0) return { error: damagedMessage(damaged) };
  if (unsupported.length > 0) return { error: unsupportedMessage(unsupported) };
  if (doc.templates.length === 0 && !doc.molecules?.length && warnings.length > 0) {
    return { error: `Unrecognised content: ${warnings[0]}` };
  }
  return { doc, warnings, kind: 'mol' };
}

/** User-facing reason a molfile is not opened: editing it would lose the listed features. */
export function unsupportedMessage(reasons: string[]): string {
  return `This structure uses features the surface editor cannot keep (${reasons.join(', ')}). It was left unchanged — open it in Ketcher to edit it.`;
}

/** User-facing reason a molfile is not opened: part of it cannot be read, so editing it would lose atoms or bonds. */
export function damagedMessage(reasons: string[]): string {
  return `This structure could not be read completely (${reasons.join(', ')}). It was left unchanged — check the file, or open it in Ketcher.`;
}

export { mergeDocs } from '../model/merge';
