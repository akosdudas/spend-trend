import { useState, type ReactNode } from 'react';

export function PageHeader({ title, subtitle, actions }: {
  title: string;
  subtitle: string;
  actions?: ReactNode;
}) {
  return <div className="page-header"><div><div className="eyebrow">HOUSEHOLD FINANCE</div><h1>{title}</h1><p>{subtitle}</p></div>{actions && <div className="header-actions">{actions}</div>}</div>;
}

export function Metric({ label, value, hint }: { label: string; value: string; hint: string }) {
  return <div className="metric panel"><span>{label}</span><strong>{value}</strong><small>{hint}</small></div>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}

export function DataTable({ rows }: { rows: Array<Record<string, string | number | null>> }) {
  const columns = Object.keys(rows[0] ?? { label: '', amount: '' });
  return <section className="panel"><div className="table-scroll"><table className="data-table"><thead><tr>{columns.map(key => <th key={key}>{key}</th>)}</tr></thead><tbody>{rows.map((row, index) => <tr key={index}>{columns.map(key => <td key={key}>{String(row[key] ?? '')}</td>)}</tr>)}</tbody></table></div>{!rows.length && <Empty>No analysis rows found.</Empty>}</section>;
}

export function JsonEditor<T>({ value, onSave }: { value: T; onSave: (next: T) => void }) {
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
  return <section className="panel"><label className="editor-label">Editable JSON<textarea className="json-editor" value={text} onChange={event => { setText(event.target.value); try { JSON.parse(event.target.value); setLocalError(''); } catch { setLocalError('JSON is incomplete or invalid; fix it before saving.'); } }} spellCheck={false} /></label><div className="form-footer">{localError ? <span className="field-error">{localError}</span> : <span>Comment keys beginning with _ are ignored.</span>}<button disabled={!!localError} className="button primary" onClick={validateAndSave}>Save changes</button></div></section>;
}
