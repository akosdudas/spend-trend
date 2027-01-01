import { useRef, useState } from 'react';
import type { BankProfile, ImportDuplicateMatch, ImportPreview, ImportStageFile, CommittedTransaction } from '../../types';

type Status = 'detecting' | 'choose' | 'parsing' | 'ready' | 'failed';

interface Entry {
  id: number;
  path: string;
  profile: string;
  status: Status;
  suggested: boolean;
  preview?: ImportPreview;
  error?: string;
}

function failureText(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

export function ImportDialog({ profiles, chooseFiles, previewPath, suggestProfile, onStage, onCancel }: {
  profiles: BankProfile[];
  chooseFiles: () => Promise<string[]>;
  previewPath: (path: string, profile: string) => Promise<ImportPreview>;
  suggestProfile: (path: string) => Promise<string | null>;
  onStage: (files: ImportStageFile[]) => Promise<void>;
  onCancel: () => void;
}) {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [staging, setStaging] = useState(false);
  const nextId = useRef(0);
  const active = useRef(new Set<number>());
  // The profile each file is currently waiting on; a slower parse for an old choice is ignored.
  const requested = useRef(new Map<number, string | null>());

  const addFiles = async () => {
    const paths = await chooseFiles();
    const picked = paths.map(path => ({
      id: nextId.current++, path, profile: '', status: 'detecting' as const, suggested: false,
    }));
    for (const entry of picked) {
      active.current.add(entry.id);
      requested.current.set(entry.id, null);
    }
    setEntries(current => [...current, ...picked]);
    for (const entry of picked) {
      void suggestProfile(entry.path)
        .then(profile => {
          if (!active.current.has(entry.id) || requested.current.get(entry.id) !== null) return;
          if (profile) {
            chooseProfile(entry, profile, true);
          } else {
            requested.current.set(entry.id, '');
            setEntries(current => current.map(item => item.id === entry.id
              ? { ...item, status: 'choose', error: undefined }
              : item));
          }
        })
        .catch(cause => {
          if (!active.current.has(entry.id) || requested.current.get(entry.id) !== null) return;
          requested.current.set(entry.id, '');
          setEntries(current => current.map(item => item.id === entry.id
            ? { ...item, status: 'choose', error: `Could not check CSV headers: ${failureText(cause)}` }
            : item));
        });
    }
  };

  const chooseProfile = (entry: Entry, profile: string, suggested = false) => {
    requested.current.set(entry.id, profile);
    setEntries(current => current.map(item => item.id === entry.id
      ? { ...item, profile, suggested, status: profile ? 'parsing' : 'choose', preview: undefined, error: undefined }
      : item));
    if (!profile) return;
    const settle = (patch: Partial<Entry>) => {
      if (requested.current.get(entry.id) !== profile) return;
      setEntries(current => current.map(item => item.id === entry.id ? { ...item, ...patch } : item));
    };
    void previewPath(entry.path, profile)
      .then(preview => settle({ status: 'ready', preview }))
      .catch(cause => settle({ status: 'failed', error: failureText(cause) }));
  };

  const remove = (id: number) => {
    active.current.delete(id);
    requested.current.delete(id);
    setEntries(current => current.filter(item => item.id !== id));
  };

  const pending = entries.some(entry => entry.status === 'detecting' || entry.status === 'choose' || entry.status === 'parsing');
  const readyFiles = entries.flatMap(entry => entry.preview
    ? [{ name: entry.path, preview: entry.preview }]
    : []);
  const stagedRows = readyFiles.reduce(
    (total, file) => total + file.preview.rows.filter(row => row.type !== 'skip').length, 0,
  );
  const canStage = entries.length > 0 && !pending && !staging && readyFiles.length > 0;
  const stage = async () => {
    if (!canStage) return;
    setStaging(true);
    try {
      await onStage(readyFiles);
    } finally {
      setStaging(false);
    }
  };

  return <div className="modal-backdrop" role="presentation">
    <section className="panel modal-panel wide" role="dialog" aria-modal="true" aria-labelledby="import-title">
      <h2 id="import-title">Import bank files</h2>
      <p>Profiles are suggested when saved profile columns uniquely match a file's headers. Confirm or change each choice; rows are staged for review and written only when you commit.</p>
      <div className="inline-actions">
        <button className="button secondary" disabled={staging} onClick={() => void addFiles()}>Choose files…</button>
        {profiles.length === 0 && <span className="muted">No bank profiles yet. Add one in Settings.</span>}
      </div>
      {entries.map(entry => <div className="import-file" key={entry.id}>
        <div className="import-file-head">
          <strong className="import-file-path" title={entry.path}>{entry.path}</strong>
          {entry.suggested && <span className="muted">Suggested</span>}
          <select aria-label={`Bank profile for ${entry.path}`} value={entry.profile} onChange={event => chooseProfile(entry, event.target.value)}>
            <option value="">Select profile</option>
            {profiles.map(profile => <option key={profile.name}>{profile.name}</option>)}
          </select>
          <button className="icon-button danger" aria-label={`Remove ${entry.path}`} onClick={() => remove(entry.id)}>×</button>
        </div>
        {entry.status === 'detecting' && <p className="muted">Checking CSV headers against saved profiles…</p>}
        {entry.status === 'choose' && <p className={entry.error ? 'warning' : 'muted'}>{entry.error ?? 'No unique header match. Choose a bank profile to read this file.'}</p>}
        {entry.status === 'parsing' && <p className="muted">Reading file…</p>}
        {entry.status === 'failed' && <div className="warning"><strong>This file could not be read.</strong>{entry.error}</div>}
        {entry.status === 'ready' && entry.preview && <FilePreview preview={entry.preview} />}
      </div>)}
      <div className="form-footer">
        <span>{readyFiles.length > 0 ? `${stagedRows} rows will be staged` : 'Nothing staged yet'}</span>
        <div className="inline-actions">
          <button className="button secondary" disabled={staging} onClick={onCancel}>Cancel</button>
          <button className="button primary" disabled={!canStage} onClick={() => void stage()}>{staging ? 'Staging…' : `Stage ${stagedRows} rows`}</button>
        </div>
      </div>
    </section>
  </div>;
}

function FilePreview({ preview }: { preview: ImportPreview }) {
  const skipped = preview.rows.filter(row => row.type === 'skip').length;
  return <div className="import-file-body">
    <p className="muted">{preview.rows.length} rows · {skipped} skipped by rules · {preview.errors.length} could not be parsed</p>
    {preview.errors.length > 0 && <div className="warning"><strong>Unreadable rows are left out.</strong>{preview.errors.slice(0, 4).map((issue, index) => <div key={index}>Line {issue.lineNumber}: {issue.message}</div>)}</div>}
    {preview.years.map(target => <div key={target.year}>
      <span className="year-chip">{target.year}: {target.imported} rows</span>
      {target.state === 'legacy' && <div className="warning">{target.year} is a legacy summary year and cannot take transactions. Committing is refused.</div>}
      {target.locked && <div className="warning">{target.year} is locked. Unlock it before committing.</div>}
      {target.possibleDuplicates.length > 0 && <DuplicateWarning year={target.year} matches={target.possibleDuplicates} />}
    </div>)}
  </div>;
}

function DuplicateWarning({ year, matches }: { year: number; matches: ImportDuplicateMatch[] }) {
  const examples = matches.slice(0, 5);
  return <div className="warning duplicate-warning">
    <strong>{matches.length} possible duplicate{matches.length === 1 ? '' : 's'} in {year}.</strong>
    Exact matches on date, amount, currency, and description. Nothing will be removed automatically.
    <details>
      <summary>Show {examples.length === matches.length ? 'matches' : `first ${examples.length} matches`}</summary>
      <ul className="duplicate-match-list">
        {examples.map((match, index) => <li key={`${match.imported.date}-${match.imported.amount}-${match.imported.rawDescription}-${index}`}>
          <div><span>Imported</span>{transactionText(match.imported)}</div>
          <div><span>Existing</span>{transactionText(match.existing)}</div>
        </li>)}
      </ul>
    </details>
  </div>;
}

function transactionText(row: CommittedTransaction) {
  return `${row.date} · ${row.amount} ${row.currency} · ${row.rawDescription || '(blank description)'}`;
}
