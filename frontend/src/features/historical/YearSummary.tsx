import { useEffect, useState } from 'react';
import { api } from '../../api';
import type { HistoricalSummary } from '../../types';
import { DataTable } from '../../components/common';

export function YearSummary({ year }: { year: number }) {
  const [summary, setSummary] = useState<HistoricalSummary[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let stale = false;
    void Promise.all([api.summary(year), api.summaryWarnings(year)]).then(([rows, issues]) => {
      if (!stale) { setSummary(rows); setWarnings(issues); }
    }).catch(() => { if (!stale) setFailed(true); });
    return () => { stale = true; };
  }, [year]);
  if (failed) return <section className="panel"><h2>{year}</h2><p className="muted">Could not load this year.</p></section>;
  return <section className="panel"><div className="panel-title"><div><h2>{year}</h2><p>Summary data is stored in data/{year}/summary.csv.</p></div></div>{warnings.length > 0 && <div className="warning"><strong>{warnings.length} malformed summary rows skipped.</strong>{warnings.map((warning, index) => <div key={index}>{warning}</div>)}</div>}{summary.length ? <DataTable rows={summary.map(row => ({ type: row.type, category: row.category, currency: row.currency, amount: row.amount }))} /> : <p className="muted">Use the CSV file for annual summary rows. Transaction years are available in Data.</p>}</section>;
}
