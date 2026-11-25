import type { BondType } from '../model/types';

/** Small 20x20 drawing of each bond type (Font Awesome has no bond icons). */
export function BondIcon({ type }: { type: BondType }) {
  const s = { stroke: 'currentColor', strokeWidth: 1.5, fill: 'none' } as const;
  const line = (y: number, extra = {}) => <line x1="3" y1={y} x2="17" y2={y} {...s} {...extra} />;
  let body;
  switch (type) {
    case 'single': body = line(10); break;
    case 'double': body = <>{line(7.5)}{line(12.5)}</>; break;
    case 'triple': body = <>{line(6.5)}{line(10)}{line(13.5)}</>; break;
    case 'singleUp': body = <polygon points="3,10 17,5 17,15" fill="currentColor" />; break;
    case 'singleDown':
      body = <>{[0, 1, 2, 3, 4].map((i) => <line key={i} x1={4 + i * 3} y1={10 - i * 0.9 - 0.5} x2={4 + i * 3} y2={10 + i * 0.9 + 0.5} {...s} />)}</>;
      break;
    case 'singleUpDown': body = <polyline points="3,10 6,6 9,14 12,6 15,14 17,10" {...s} />; break;
    case 'doubleCisTrans': body = <><line x1="3" y1="7.5" x2="17" y2="12.5" {...s} /><line x1="3" y1="12.5" x2="17" y2="7.5" {...s} /></>; break;
    case 'any': body = line(10, { strokeDasharray: '3 3' }); break;
    case 'aromatic': body = <>{line(7.5, { strokeDasharray: '3 3' })}{line(12.5)}</>; break;
    case 'singleDouble': body = <>{line(7.5, { strokeDasharray: '1.5 2' })}{line(12.5)}</>; break;
    case 'singleAromatic': body = <>{line(7.5)}{line(12.5, { strokeDasharray: '3 3' })}</>; break;
    case 'doubleAromatic': body = <>{line(9)}{line(12)}{line(5, { strokeDasharray: '3 3' })}</>; break;
    case 'dative': body = <><line x1="3" y1="10" x2="15" y2="10" {...s} /><polygon points="17,10 12,7 12,13" fill="currentColor" /></>; break;
    case 'hydrogen': body = line(10, { strokeDasharray: '1.5 2.5', strokeWidth: 2 }); break;
  }
  return <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">{body}</svg>;
}
