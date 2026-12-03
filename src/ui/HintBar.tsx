import { buildInfo, versionLabel } from '../version';

export function HintBar({ text, zoomPercent }: { text: string; zoomPercent: number }) {
  const info = buildInfo();
  return (
    <div className="ssc-hintbar" data-testid="hint-bar">
      <span data-testid="hint-text">{text}</span>
      <span className="ssc-zoom" data-testid="zoom-percent">{Math.round(zoomPercent)}%</span>
      <span className="ssc-version" data-testid="version" title={`Surface Chemistry Editor ${info.version}${info.channel === 'development' ? ' (development)' : ''}, built ${info.buildDate} ${info.buildTime} UTC`}>
        {versionLabel(info)}
      </span>
    </div>
  );
}
