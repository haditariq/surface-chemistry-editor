export function HintBar({ text, zoomPercent }: { text: string; zoomPercent: number }) {
  return (
    <div className="ssc-hintbar" data-testid="hint-bar">
      <span data-testid="hint-text">{text}</span>
      <span className="ssc-zoom" data-testid="zoom-percent">{Math.round(zoomPercent)}%</span>
    </div>
  );
}
