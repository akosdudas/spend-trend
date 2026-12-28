import type { BankProfile } from '../../types';

export function ImportPanel({ profiles, profileName, setProfileName, onChoose, stagedCount, onCommit }: {
  profiles: BankProfile[];
  profileName: string;
  setProfileName: (name: string) => void;
  onChoose: (file?: File) => void;
  stagedCount: number;
  onCommit: () => void;
}) {
  return <section className="panel import-panel"><div className="import-label"><span className="import-icon">↑</span><div><strong>Import bank CSV</strong><small>Choose the matching bank profile, then review the parsed rows before committing.</small></div></div><select value={profileName} onChange={event => setProfileName(event.target.value)}><option value="">Select profile</option>{profiles.map(profile => <option key={profile.name}>{profile.name}</option>)}</select><label className="button secondary file-button">Choose CSV<input type="file" accept=".csv,text/csv" onChange={event => onChoose(event.target.files?.[0])} /></label>{stagedCount > 0 && <button className="button primary" onClick={onCommit}>Commit {stagedCount} rows</button>}</section>;
}
