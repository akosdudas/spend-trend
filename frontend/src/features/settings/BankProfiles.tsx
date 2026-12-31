import { useState } from 'react';
import type { BankProfile, ImportPreview } from '../../types';
import type { Workspace } from '../../app/useWorkspace';
import { DataTable } from '../../components/common';

const newProfile = (): BankProfile => ({
  name: '', defaultCurrency: 'EUR', delimiter: ';', dateColumn: 'Date', dateFormat: '%Y-%m-%d',
  amountColumn: 'Amount', decimalSeparator: ',', descriptionColumns: ['Description'],
});

function ProfileDialog({ profile, isNew, onCancel, onSave, onTest }: {
  profile: BankProfile;
  isNew: boolean;
  onCancel: () => void;
  onSave: (profile: BankProfile) => Promise<boolean>;
  onTest: (profile: BankProfile, file: File) => Promise<ImportPreview>;
}) {
  const [draft, setDraft] = useState<BankProfile>({ ...profile, descriptionColumns: [...profile.descriptionColumns] });
  const [sample, setSample] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [testError, setTestError] = useState('');
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);

  const change = (patch: Partial<BankProfile>) => {
    setDraft(current => ({ ...current, ...patch }));
    setPreview(null);
    setTestError('');
  };
  const updateDescription = (index: number, value: string) => {
    change({ descriptionColumns: draft.descriptionColumns.map((column, item) => item === index ? value : column) });
  };
  const valid = draft.name.trim() && draft.defaultCurrency.trim() && draft.dateColumn.trim()
    && draft.dateFormat.trim() && draft.amountColumn.trim()
    && draft.descriptionColumns.every(column => column.trim());

  const test = async () => {
    if (!sample || testing) return;
    setTesting(true);
    setTestError('');
    setPreview(null);
    try {
      setPreview(await onTest(draft, sample));
    } catch (cause) {
      setTestError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setTesting(false);
    }
  };

  const save = async () => {
    if (!valid || saving) return;
    setSaving(true);
    const saved = await onSave({
      ...draft,
      name: draft.name.trim(),
      defaultCurrency: draft.defaultCurrency.trim().toUpperCase(),
      currencyColumn: draft.currencyColumn?.trim() || null,
      dateColumn: draft.dateColumn.trim(),
      dateFormat: draft.dateFormat.trim(),
      amountColumn: draft.amountColumn.trim(),
      descriptionColumns: draft.descriptionColumns.map(column => column.trim()),
    });
    setSaving(false);
    if (saved) onCancel();
  };

  return <div className="modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget && !saving && !testing) onCancel(); }}>
    <section className="panel modal-panel wide bank-profile-dialog" role="dialog" aria-modal="true" aria-labelledby="bank-profile-title">
      <div className="panel-title"><div>
        <h2 id="bank-profile-title">{isNew ? 'Add bank profile' : `Edit ${profile.name}`}</h2>
        <p>Match the column names in your bank’s CSV export. You can test this draft before saving.</p>
      </div><button className="icon-button" aria-label="Close" disabled={saving || testing} onClick={onCancel}>×</button></div>

      <div className="profile-form-grid">
        <div className="profile-form-column">
          <label>Profile name<input autoFocus value={draft.name} onChange={event => change({ name: event.target.value })} placeholder="e.g. Everyday account" /><small>A label used to identify this bank during import.</small></label>
          <label>CSV delimiter<select value={draft.delimiter} onChange={event => change({ delimiter: event.target.value })}><option value=",">Comma (,)</option><option value=";">Semicolon (;)</option><option value="\t">Tab</option></select><small>The character separating columns in the file.</small></label>
          <label>Amount column<input value={draft.amountColumn} onChange={event => change({ amountColumn: event.target.value })} placeholder="Amount" /><small>Choose the signed amount: negative is expense, positive is income.</small></label>
          <label>Decimal separator<select value={draft.decimalSeparator} onChange={event => change({ decimalSeparator: event.target.value as BankProfile['decimalSeparator'] })}><option value=",">Comma (12,34)</option><option value=".">Period (12.34)</option></select><small>Used for the fractional part of an amount.</small></label>
        </div>
        <div className="profile-form-column">
          <label>Default currency<input value={draft.defaultCurrency} onChange={event => change({ defaultCurrency: event.target.value })} placeholder="EUR" /><small>ISO currency code used when the CSV has no currency column.</small></label>
          <label><span className="profile-field-title">Currency column <span className="optional-label">Optional</span></span><input value={draft.currencyColumn ?? ''} onChange={event => change({ currencyColumn: event.target.value || null })} placeholder="Leave blank to use default" /><small>Exact header name for rows that include their own currency.</small></label>
          <label>Date column<input value={draft.dateColumn} onChange={event => change({ dateColumn: event.target.value })} placeholder="Date" /><small>Exact CSV header for the transaction date.</small></label>
          <label>CSV date format<input value={draft.dateFormat} onChange={event => change({ dateFormat: event.target.value })} placeholder="%Y-%m-%d" /><small>How dates are written in this CSV (e.g. %Y-%m-%d, %d.%m.%Y, or %m/%d/%Y). Parsed date previews include the year and use the operating-system month name.</small></label>
        </div>
      </div>

      <div className="profile-description-fields">
        <div className="profile-section-heading"><div><strong>Description columns</strong><small>These CSV columns are joined, in order, to make each transaction’s description. This is the text you’ll see on transactions and the text categorization rules search. Put the most useful label first.</small></div><button className="button secondary" onClick={() => change({ descriptionColumns: [...draft.descriptionColumns, ''] })}>＋ Add column</button></div>
        {draft.descriptionColumns.map((column, index) => <div className="profile-column-row" key={index}>
          <span className="profile-column-index">{index + 1}</span><input aria-label={`Description column ${index + 1}`} value={column} onChange={event => updateDescription(index, event.target.value)} placeholder="Exact CSV header" />
          <button className="icon-button" aria-label={`Remove description column ${index + 1}`} disabled={draft.descriptionColumns.length === 1} onClick={() => change({ descriptionColumns: draft.descriptionColumns.filter((_, item) => item !== index) })}>×</button>
        </div>)}
      </div>

      <div className="profile-test-box">
        <div className="profile-section-heading"><div><strong>Test this profile</strong><small>Choose a sample CSV to see the first rows as they will be imported. Unsaved edits are included.</small></div></div>
        <div className="profile-test-controls">
          <label className="button secondary file-button">{sample ? 'Change sample CSV' : 'Choose sample CSV'}<input type="file" accept=".csv,text/csv" onChange={event => { setSample(event.target.files?.[0] ?? null); setPreview(null); setTestError(''); }} /></label>
          <span className="profile-sample-name">{sample?.name ?? 'No file selected'}</span>
          <button className="button primary" disabled={!sample || testing} onClick={() => void test()}>{testing ? 'Testing…' : 'Test parse'}</button>
        </div>
        {testError && <p className="field-error" role="alert">{testError}</p>}
        {preview && <div className="bank-profile-preview">
          <p><strong>{preview.rows.length}</strong> normalized rows · <strong>{preview.errors.length}</strong> parse errors</p>
          {preview.rows.length > 0 && <DataTable panel={false} rows={preview.rows.slice(0, 8).map(row => ({ date: row.date, amount: row.amount, currency: row.currency, type: row.type, description: row.rawDescription }))} />}
          {!preview.rows.length && !preview.errors.length && <p>No transaction rows found in this file.</p>}
          {preview.errors.map((issue, index) => <div className="warning" key={index}>Line {issue.lineNumber}: {issue.message}</div>)}
        </div>}
      </div>

      <div className="form-footer"><span className="profile-json-note">Saved in the app’s bank-profiles.json configuration.</span><div className="inline-actions"><button className="button secondary" disabled={saving || testing} onClick={onCancel}>Cancel</button><button className="button primary" disabled={!valid || saving || testing} onClick={() => void save()}>{saving ? 'Saving…' : 'Save profile'}</button></div></div>
    </section>
  </div>;
}

export function BankProfiles({ workspace }: {
  workspace: Pick<Workspace, 'profiles' | 'saveProfiles' | 'testBankProfile'>;
}) {
  const [editing, setEditing] = useState<{ index: number | null; profile: BankProfile } | null>(null);
  const [deleting, setDeleting] = useState<number | null>(null);
  const [deleteError, setDeleteError] = useState('');
  const [deletingBusy, setDeletingBusy] = useState(false);

  const saveProfile = async (profile: BankProfile): Promise<boolean> => {
    const index = editing?.index ?? null;
    const next = [...workspace.profiles];
    if (index === null) next.push(profile);
    else next[index] = profile;
    return workspace.saveProfiles(next);
  };
  const removeProfile = async () => {
    if (deleting === null || deletingBusy) return;
    setDeletingBusy(true);
    setDeleteError('');
    const next = workspace.profiles.filter((_, index) => index !== deleting);
    const saved = await workspace.saveProfiles(next);
    setDeletingBusy(false);
    if (saved) setDeleting(null);
    else setDeleteError('Could not delete the profile. Check the app notice and try again.');
  };

  return <>
    <section className="panel bank-profiles-panel">
      <div className="panel-title"><div><h2>Bank profiles</h2><p>Tell the app how to read each bank’s CSV export. Test a profile with a sample file before importing.</p></div><button className="button primary" onClick={() => setEditing({ index: null, profile: newProfile() })}>＋ Add profile</button></div>
      {workspace.profiles.length ? <div className="table-scroll"><table className="data-table bank-profile-list"><thead><tr><th>Profile</th><th>CSV format</th><th>Currency</th><th>Description fields</th><th aria-label="Actions" /></tr></thead><tbody>
        {workspace.profiles.map((profile, index) => <tr key={`${profile.name}-${index}`}>
          <td><strong>{profile.name}</strong></td>
          <td><span className="profile-format-chip">{profile.delimiter === '\t' ? 'Tab' : profile.delimiter === ';' ? 'Semicolon' : 'Comma'}</span><small>{profile.dateColumn} · {profile.dateFormat}</small></td>
          <td>{profile.currencyColumn || profile.defaultCurrency}<small>{profile.currencyColumn ? `default ${profile.defaultCurrency}` : 'default currency'}</small></td>
          <td>{profile.descriptionColumns.join(' + ') || 'None'}</td>
          <td><div className="inline-actions"><button className="button secondary" onClick={() => setEditing({ index, profile })}>Edit</button><button className="icon-button danger" aria-label={`Delete ${profile.name}`} onClick={() => { setDeleting(index); setDeleteError(''); }}>×</button></div></td>
        </tr>)}
      </tbody></table></div> : <div className="profile-list-empty"><strong>No bank profiles yet</strong><span>Add a profile to map a bank CSV’s columns, then test it with a sample export.</span></div>}
    </section>

    {editing && <ProfileDialog key={`${editing.index ?? 'new'}-${editing.profile.name}`} profile={editing.profile} isNew={editing.index === null} onCancel={() => setEditing(null)} onSave={saveProfile} onTest={async (profile, file) => workspace.testBankProfile(profile, Array.from(new Uint8Array(await file.arrayBuffer())))} />}
    {deleting !== null && <div className="modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget && !deletingBusy) setDeleting(null); }}>
      <section className="panel modal-panel" role="dialog" aria-modal="true" aria-labelledby="delete-profile-title">
        <h2 id="delete-profile-title">Delete this profile?</h2><p>{workspace.profiles[deleting]?.name} will be removed from the saved profiles. Existing transactions are not changed.</p>
        {deleteError && <p className="field-error" role="alert">{deleteError}</p>}
        <div className="form-footer"><button className="button secondary" disabled={deletingBusy} onClick={() => setDeleting(null)}>Cancel</button><button className="button primary danger-button" disabled={deletingBusy} onClick={() => void removeProfile()}>{deletingBusy ? 'Deleting…' : 'Delete profile'}</button></div>
      </section>
    </div>}
  </>;
}
