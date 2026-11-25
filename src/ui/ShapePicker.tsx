import { useState } from 'react';
import { Accordion, Modal, Nav } from 'react-bootstrap';
import type { Catalog, Category, Shape } from '../catalog/catalog';

export function ShapePicker({ catalog, show, replaceMode, onClose, onPick }: {
  catalog: Catalog | null;
  show: boolean;
  /** true when picking a replacement for an existing shape */
  replaceMode?: boolean;
  onClose(): void;
  onPick(shape: Shape): void;
}) {
  const [category, setCategory] = useState<Category>('basic');
  const tabs = catalog ? catalog.tabs[category] : [];
  return (
    <Modal show={show} onHide={onClose} size="lg" centered scrollable className="ssc-picker-dialog">
      <Modal.Header closeButton>
        <Modal.Title>{replaceMode ? 'Replace shape' : 'Shapes'}</Modal.Title>
      </Modal.Header>
      <Modal.Body>
        <Nav variant="tabs" activeKey={category} onSelect={(k) => k && setCategory(k as Category)} className="mb-3">
          <Nav.Item><Nav.Link eventKey="basic">Basic</Nav.Link></Nav.Item>
          <Nav.Item><Nav.Link eventKey="semantic">Semantic</Nav.Link></Nav.Item>
        </Nav>
        {!catalog && <p>Loading shapes…</p>}
        <Accordion key={category} defaultActiveKey={tabs[0] ? String(tabs[0].id) : undefined} alwaysOpen>
          {tabs.map((tab) => (
            <Accordion.Item eventKey={String(tab.id)} key={tab.id}>
              <Accordion.Header>{tab.label}</Accordion.Header>
              <Accordion.Body>
                {tab.groups.map((g) => (
                  <div key={g.id} className="ssc-picker-group">
                    {tab.groups.length > 1 && <div className="ssc-acc-group-label" title={g.description}>{g.label}</div>}
                    <div className="ssc-shape-grid">
                      {g.shapes.map((s) => (
                        <button key={s.templateId} type="button" className="ssc-shape-btn" title={`${g.label} ${s.iconName}`} onClick={() => onPick(s)}>
                          <img src={s.url} alt={s.iconName} width={64} height={64} />
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </Accordion.Body>
            </Accordion.Item>
          ))}
        </Accordion>
      </Modal.Body>
    </Modal>
  );
}
