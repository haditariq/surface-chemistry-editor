import { useEffect, useRef, useState } from 'react';
import { Button, Form, Modal } from 'react-bootstrap';
import type { Catalog } from '../catalog/catalog';
import { FORMAT_LABELS, serialize } from '../io/fileIO';
import type { FileFormat } from '../io/fileIO';
import { toBase64Utf8 } from '../io/svgExport';
import type { Doc } from '../model/types';

export interface Serialized { text: string; mime: string; ext: string; note?: string }

export function downloadText(name: string, s: Serialized) {
  const url = URL.createObjectURL(new Blob([s.text], { type: `${s.mime};charset=utf-8` }));
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function SaveDialog({ show, doc, catalog, getSvg, onClose }: {
  show: boolean;
  doc: Doc;
  catalog: Catalog | null;
  /** Resolves with exactly what getSVG() returns. */
  getSvg(): Promise<string>;
  onClose(): void;
}) {
  const [name, setName] = useState('surface');
  const [format, setFormat] = useState<FileFormat>('mol');
  const [out, setOut] = useState<Serialized | null>(null);
  const [copied, setCopied] = useState<'ok' | 'fail' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!show || !catalog) return;
    let live = true;
    setCopied(null); setError(null);
    if (format === 'svg') {
      setOut(null);
      getSvg()
        .then((text) => { if (live) setOut({ text, mime: 'image/svg+xml', ext: 'svg' }); })
        .catch((e) => { if (live) setError(`Could not create the SVG: ${(e as Error).message ?? e}`); });
    } else {
      setOut(serialize(doc, format, { catalog, svgText: new Map() }));
    }
    return () => { live = false; };
  }, [show, format, doc, catalog, getSvg]);

  const fileName = `${name.trim() || 'surface'}.${out?.ext ?? format}`;
  const copy = async () => {
    if (!out) return;
    try {
      await navigator.clipboard.writeText(out.text);
      setCopied('ok');
    } catch {
      // No clipboard API (or permission denied): select the text and use the legacy command.
      const el = area.current;
      el?.focus(); el?.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch { ok = false; }
      setCopied(ok ? 'ok' : 'fail');
    }
  };
  const save = () => { if (out) { downloadText(fileName, out); onClose(); } };

  return (
    <Modal show={show} onHide={onClose} size="lg" centered scrollable className="ssc-save-dialog">
      <Modal.Header closeButton><Modal.Title>Save structure</Modal.Title></Modal.Header>
      <Modal.Body>
        <div className="d-flex gap-3 mb-3 align-items-end">
          <Form.Group className="flex-grow-1">
            <Form.Label htmlFor="ssc-save-name">File name</Form.Label>
            <Form.Control id="ssc-save-name" size="sm" value={name} onChange={(e) => setName(e.target.value)} />
          </Form.Group>
          <Form.Group>
            <Form.Label htmlFor="ssc-save-format">Format</Form.Label>
            <Form.Select id="ssc-save-format" size="sm" value={format} onChange={(e) => setFormat(e.target.value as FileFormat)}>
              {(Object.keys(FORMAT_LABELS) as FileFormat[]).map((f) => <option key={f} value={f}>{FORMAT_LABELS[f]}</option>)}
            </Form.Select>
          </Form.Group>
          {format === 'mol' && out?.note && <span className="ssc-badge" data-testid="save-note">{out.note}</span>}
        </div>
        {format === 'svg' && out && (
          <div className="ssc-save-image mb-2" data-testid="save-image">
            <img alt="SVG preview" style={{ maxWidth: '100%' }} src={`data:image/svg+xml;base64,${toBase64Utf8(out.text)}`} />
          </div>
        )}
        {error && <div className="alert alert-danger py-1" data-testid="save-error">{error}</div>}
        <Form.Control ref={area} as="textarea" readOnly rows={12} className="font-monospace ssc-code"
          aria-label="Preview" data-testid="save-preview" value={out?.text ?? (error ? '' : 'Loading…')} />
        {copied && (
          <div className={`ssc-status ssc-status--${copied === 'ok' ? 'success' : 'danger'}`} role="status" data-testid="copy-status">
            <i className={`fa ${copied === 'ok' ? 'fa-check-circle' : 'fa-exclamation-circle'}`} aria-hidden="true" />
            {copied === 'ok' ? 'Copied' : 'Copy failed — text selected, press Ctrl+C'}
          </div>
        )}
      </Modal.Body>
      <Modal.Footer>
        <Button variant="light" className="ssc-footer-start" onClick={copy} disabled={!out}><i className="fa fa-clipboard" aria-hidden="true" /> Copy to clipboard</Button>
        <Button variant="primary" onClick={save} disabled={!out}><i className="fa fa-floppy-o" aria-hidden="true" /> Save</Button>
        <Button variant="light" onClick={onClose}>Cancel</Button>
      </Modal.Footer>
    </Modal>
  );
}
