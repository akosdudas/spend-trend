import { useEffect, useRef } from 'react';
import type { YearInfo } from '../../types';

export function YearStrip({ years, selected, stagedCount, showStaged, stagedSelected, onSelect, onSelectStaged, onImport, onAddNextYear, busy }: {
  years: YearInfo[];
  selected: number;
  stagedCount: number;
  showStaged: boolean;
  stagedSelected: boolean;
  onSelect: (year: number) => void;
  onSelectStaged: () => void;
  onImport: () => void;
  onAddNextYear: () => void;
  busy: boolean;
}) {
  const activeRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [selected, stagedSelected]);
  const newestFirst = [...years].sort((left, right) => right.year - left.year);

  return <div className="year-strip">
    <div className="year-tabs" role="tablist" aria-label="Years">
      {showStaged && <button
        role="tab"
        aria-selected={stagedSelected}
        className={`year-tab staged-tab ${stagedSelected ? 'active' : ''}`}
        onClick={onSelectStaged}
      >
        Staged{stagedCount > 0 && <small>{stagedCount}</small>}
      </button>}
      {newestFirst.map(item => <button
        key={item.year}
        ref={!stagedSelected && item.year === selected ? activeRef : undefined}
        role="tab"
        aria-selected={!stagedSelected && item.year === selected}
        className={`year-tab ${!stagedSelected && item.year === selected ? 'active' : ''}`}
        onClick={() => onSelect(item.year)}
      >
        {item.year}
        {item.state === 'legacy' && <small>legacy</small>}
        {item.locked && <small>locked</small>}
      </button>)}
    </div>
    <div className="year-strip-actions">
      <button className="add-year-link" disabled={busy} onClick={onAddNextYear}>Add next year</button>
      <button className="button primary import-button" onClick={onImport}>＋ Import CSV</button>
    </div>
  </div>;
}
