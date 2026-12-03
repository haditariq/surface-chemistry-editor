import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Form, Modal } from 'react-bootstrap';
import type { Catalog } from '../catalog/catalog';
import { parseAny } from '../io/fileIO';
import { MergeConflictError } from '../model/merge';
import type { Doc } from '../model/types';

/** Text pasted on the canvas that could not be added cleanly, shown with its message so nothing is lost. */
export type PastedText = { text: string; error: string | null; warnings: string[] };

export function OpenDialog({ show, catalog, pasted, onClose, onOpenAsNew, onAddToCanvas }: {
  show: boolean;
  catalog: Catalog | null;
  pasted?: PastedText | null;
  onClose(): void;
  onOpenAsNew(doc: Doc): void;
  onAddToCanvas(doc: Doc): void;
}) {
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!pasted) return;
    setText(pasted.text); setError(pasted.error); setWarnings(pasted.warnings);
  }, [pasted]);

  const run = (apply: (doc: Doc) => void) => {
    if (!catalog) { setError('Shapes are still loading, try again in a moment.'); return; }
    const r = parseAny(text, catalog);
    if ('error' in r) { setError(r.error); setWarnings([]); return; }
    // Add to canvas refuses a V2000/V3000 molecule clash: shown like a parse error. Other errors propagate.
    try { apply(r.doc); } catch (e) {
      if (!(e instanceof MergeConflictError)) throw e;
      setError(e.message); setWarnings([]); return;
    }
    setError(null); setWarnings(r.warnings);
    setText('');
    // With warnings the dialog stays open so they can be read; without, there is nothing left to do.
    if (r.warnings.length === 0) onClose();
  };
  const close = () => { setError(null); setWarnings([]); onClose(); };
  const pickFile = async (f: File | undefined) => {
    if (!f) return;
    setText(await f.text()); setError(null); setWarnings([]);
    if (file.current) file.current.value = '';
  };

  return (
    <Modal show={show} onHide={close} size="lg" centered scrollable className="ssc-open-dialog">
      <Modal.Header closeButton><Modal.Title>Open structure</Modal.Title></Modal.Header>
      <Modal.Body>
        <div className="mb-2">
          <input ref={file} type="file" accept=".mol,.sdf,.json,.txt" hidden data-testid="open-file" onChange={(e) => pickFile(e.target.files?.[0])} />
          <Button size="sm" variant="light" onClick={() => file.current?.click()}><i className="fa fa-folder-open-o" aria-hidden="true" /> Open from file</Button>
        </div>
        <Form.Control as="textarea" rows={14} className="font-monospace ssc-code" aria-label="Paste content"
          placeholder="Paste a molfile (.mol, .sdf) or surface editor JSON here" data-testid="open-text"
          value={text} onChange={(e) => { setText(e.target.value); setError(null); }} />
        {error && <Alert variant="danger" className="mt-2 mb-0 py-1" data-testid="open-error">{error}</Alert>}
        {warnings.length > 0 && (
          <Alert variant="warning" className="mt-2 mb-0 py-1" data-testid="open-warnings">
            <ul className="mb-0 ps-3">{warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
          </Alert>
        )}
      </Modal.Body>
      <Modal.Footer>
        <Button variant="light" className="ssc-footer-start" disabled={!text.trim()} onClick={() => run(onAddToCanvas)}>Add to canvas</Button>
        <Button variant="primary" disabled={!text.trim()} onClick={() => run(onOpenAsNew)}>Open as new</Button>
        <Button variant="light" onClick={close}>Cancel</Button>
      </Modal.Footer>
    </Modal>
  );
}
