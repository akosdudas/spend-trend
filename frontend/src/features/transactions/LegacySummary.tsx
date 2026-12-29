import { useEffect, useState } from 'react';
import { api } from '../../api';
import type { HistoricalSummary } from '../../types';
import { DataTable } from '../../components/common';

export function LegacySummary({ year }: { year: number }) {
  const [summary, setSummary] = useState<HistoricalSummary[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let stale = false;
    setFailed(false);
    void Promise.all([api.summary(year), api.summaryWarnings(year)]).then(([rows, issues]) => {
      if (!stale) { setSummary(rows); setWarnings(issues); }
    }).catch(() => { if (!stale) setFailed(true); });
    return () => { stale = true; };
  }, [year]);
  if (failed) return <p className="muted">Could not load this year.</p>;
  return <>
    <p className="muted">Annual totals from data/{year}/summary.csv. Read-only here; edit the file to change them.</p>
    {warnings.length > 0 && <div className="warning"><strong>{warnings.length} malformed summary rows skipped.</strong>{warnings.map((warning, index) => <div key={index}>{warning}</div>)}</div>}
    {summary.length ? <DataTable rows={summary.map(row => ({ type: row.type, category: row.category, currency: row.currency, amount: row.amount }))} /> : <p className="muted">No summary rows.</p>}
  </>;
}
