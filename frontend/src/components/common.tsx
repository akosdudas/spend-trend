import { useState, type ReactNode } from 'react';

export function Metric({ label, value, hint }: { label: string; value: string; hint: string }) {
  return <div className="metric panel"><span>{label}</span><strong>{value}</strong><small>{hint}</small></div>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}

export function DataTable({ rows, panel = true }: { rows: Array<Record<string, string | number | null>>; panel?: boolean }) {
  const columns = Object.keys(rows[0] ?? { label: '', amount: '' });
  const content = <><div className="table-scroll"><table className="data-table"><thead><tr>{columns.map(key => <th key={key}>{key}</th>)}</tr></thead><tbody>{rows.map((row, index) => <tr key={index}>{columns.map(key => <td key={key}>{String(row[key] ?? '')}</td>)}</tr>)}</tbody></table></div>{!rows.length && <Empty>No analysis rows found.</Empty>}</>;
  return panel ? <section className="panel">{content}</section> : <div>{content}</div>;
}

export function JsonEditor<T>({ value, onSave, panel = true }: { value: T; onSave: (next: T) => void; panel?: boolean }) {
  const [text, setText] = useState(JSON.stringify(value, null, 2));
  const [localError, setLocalError] = useState('');
  const validateAndSave = () => {
    try {
      onSave(JSON.parse(text) as T);
      setLocalError('');
    } catch {
      setLocalError('JSON is incomplete or invalid; fix it before saving.');
    }
  };
  const content = <><label className="editor-label">Editable JSON<textarea className="json-editor" value={text} onChange={event => { setText(event.target.value); try { JSON.parse(event.target.value); setLocalError(''); } catch { setLocalError('JSON is incomplete or invalid; fix it before saving.'); } }} spellCheck={false} /></label><div className="form-footer">{localError ? <span className="field-error">{localError}</span> : <span>Comment keys beginning with _ are ignored.</span>}<button disabled={!!localError} className="button primary" onClick={validateAndSave}>Save changes</button></div></>;
  return panel ? <section className="panel">{content}</section> : <div>{content}</div>;
}
