import { Button, Modal } from 'react-bootstrap';
import { buildInfo } from '../version';

/** Like Ketcher's About dialog: which editor build is running, for support questions. */
export function AboutDialog({ show, onClose }: { show: boolean; onClose(): void }) {
  const info = buildInfo();
  return (
    <Modal show={show} onHide={onClose} size="sm" centered>
      <Modal.Header closeButton><Modal.Title as="h6">About</Modal.Title></Modal.Header>
      <Modal.Body>
        <div className="fw-semibold">Surface Chemistry Editor</div>
        <div data-testid="about-version">Version {info.version}</div>
        <div data-testid="about-build">Build at {info.buildDate} {info.buildTime} UTC</div>
        <div data-testid="about-channel" className="text-muted">{info.channel === 'development' ? 'Development build' : 'Production build'}</div>
      </Modal.Body>
      <Modal.Footer><Button variant="primary" size="sm" onClick={onClose}>OK</Button></Modal.Footer>
    </Modal>
  );
}
