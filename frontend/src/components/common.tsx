import type { ReactNode } from 'react';
import { formatDate } from '../dateFormat';

export function Metric({ label, value, hint }: { label: string; value: string; hint: string }) {
  return <div className="metric panel"><span>{label}</span><strong>{value}</strong><small>{hint}</small></div>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}

export function DataTable({ rows, panel = true }: { rows: Array<Record<string, string | number | null>>; panel?: boolean }) {
  const columns = Object.keys(rows[0] ?? { label: '', amount: '' });
  const content = <><div className="table-scroll"><table className="data-table"><thead><tr>{columns.map(key => <th key={key}>{key}</th>)}</tr></thead><tbody>{rows.map((row, index) => <tr key={index}>{columns.map(key => <td key={key}>{key === 'date' ? formatDate(String(row[key] ?? '')) : String(row[key] ?? '')}</td>)}</tr>)}</tbody></table></div>{!rows.length && <Empty>No analysis rows found.</Empty>}</>;
  return panel ? <section className="panel">{content}</section> : <div>{content}</div>;
}
