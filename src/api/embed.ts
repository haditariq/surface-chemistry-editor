import type { Catalog } from '../catalog/catalog';
import { foreignAtomsMessage } from '../io/fileIO';
import { readMolfile } from '../io/molfileReader';
import { writeMolfile } from '../io/molfileWriter';
import { fromNative, toNative } from '../io/nativeFormat';
import { exportSvg } from '../io/svgExport';
import type { Action } from '../model/reducer';
import type { Doc } from '../model/types';

export interface SurfaceEditorApi {
  setMolecule(molfile: string): Promise<void>;
  getMolfile(): string;
  getSVG(): Promise<string>;
  getDocument(): object;
  setDocument(json: object): void;
  isEmpty(): boolean;
  subscribe(ev: 'change', cb: () => void): () => void;
}

export interface EmbedHooks {
  /** Replace the document and reset undo history and selection. */
  reset(doc: Doc): void;
  /** Show (message) or clear (null) the notice that the loaded structure is protected and not editable here. */
  protect(message: string | null): void;
}

export interface EmbedHandle {
  /** Call after every committed document change. */
  notifyChange(): void;
  /** Same string getSVG() returns (fetches missing shape images first). */
  getSvg(): Promise<string>;
  /** Fetch shape images for a document that was just loaded or merged. */
  prefetch(doc: Doc): void;
}

declare global { interface Window { surfaceEditor?: SurfaceEditorApi } }

let initPosted = false;

/**
 * Installs window.surfaceEditor and tells the host (once) that the editor is ready.
 * `get` must return the latest committed document, not a render snapshot.
 */
export function installEmbedApi(get: () => Doc, dispatch: (a: Action) => void, catalog: Catalog, hooks: EmbedHooks): EmbedHandle {
  const listeners = new Set<() => void>();
  // templateId -> svg text; a failed fetch leaves no entry, so that shape is exported as a plain rect.
  const cache = new Map<number, string>();
  const pending = new Map<number, Promise<void>>();
  // Failed ids are retried only from getSVG, so a 404 is not re-fetched and re-warned on every change.
  const failed = new Set<number>();

  const ensureFetched = (doc: Doc, retryFailed = false) => {
    for (const t of doc.templates) {
      const id = t.templateId;
      const shape = catalog.byId.get(id);
      if (cache.has(id) || pending.has(id) || !shape || (failed.has(id) && !retryFailed)) continue;
      failed.delete(id);
      pending.set(id, fetch(shape.url)
        .then((r) => (r.ok ? r.text() : Promise.reject(new Error(`HTTP ${r.status}`))))
        .then((text) => { cache.set(id, text); })
        .catch((e) => { failed.add(id); console.warn(`shape ${id} could not be loaded for export`, e); })
        .finally(() => { pending.delete(id); }));
    }
  };

  const getSvg = async () => {
    const doc = get();
    ensureFetched(doc, true);
    await Promise.all([...pending.values()]);
    return exportSvg(doc, cache);
  };

  // A structure with real chemical atoms cannot be drawn here: turning its atoms into beads would
  // destroy the chemistry on save. Keep it verbatim and hand it back unchanged until another
  // structure is loaded. getSVG returns '' so the host renders the picture from the molfile.
  let protectedMolfile: string | null = null;
  const setProtected = (molfile: string | null, message: string | null) => {
    protectedMolfile = molfile;
    hooks.protect(message);
  };

  const api: SurfaceEditorApi = {
    async setMolecule(molfile) {
      const { doc, warnings, foreignAtoms } = readMolfile(molfile, catalog);
      if (foreignAtoms.length > 0) {
        setProtected(molfile, foreignAtomsMessage(foreignAtoms));
        hooks.reset({ templates: [], bonds: [], labels: [] });
        return;
      }
      if (warnings.length) console.warn('molfile warnings:', warnings);
      setProtected(null, null);
      hooks.reset(doc);
      ensureFetched(doc);
    },
    getMolfile: () => protectedMolfile ?? writeMolfile(get()),
    getSVG: () => (protectedMolfile !== null ? Promise.resolve('') : getSvg()),
    getDocument: () => toNative(get()),
    setDocument(json) { setProtected(null, null); dispatch({ type: 'load', doc: fromNative(json) }); },
    isEmpty: () => protectedMolfile === null && get().templates.length === 0,
    subscribe(_ev, cb) {
      listeners.add(cb);
      return () => { listeners.delete(cb); };
    },
  };

  window.surfaceEditor = api;
  ensureFetched(get());
  if (!initPosted) {
    initPosted = true;
    window.parent.postMessage({ eventType: 'init' }, '*');
  }
  return {
    getSvg,
    prefetch: (doc) => ensureFetched(doc),
    notifyChange() {
      ensureFetched(get());
      listeners.forEach((cb) => { try { cb(); } catch (e) { console.error(e); } });
    },
  };
}
