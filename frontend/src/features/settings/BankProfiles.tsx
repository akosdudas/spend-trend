import type { BankProfile } from '../../types';
import { api } from '../../api';
import type { Workspace } from '../../app/useWorkspace';
import { DataTable, JsonEditor } from '../../components/common';

export function BankProfiles({ workspace }: {
  workspace: Pick<Workspace, 'profiles' | 'setProfiles' | 'profileName' | 'setProfileName' | 'profileTest' | 'testProfile' | 'saveConfig'>;
}) {
  const addProfile = () => workspace.setProfiles([...workspace.profiles, {
    name: 'New profile', defaultCurrency: 'EUR', delimiter: ',', dateColumn: 'Date',
    dateFormat: '%Y-%m-%d', amountColumn: 'Amount', decimalSeparator: '.',
    descriptionColumns: ['Description'],
  }]);
  const saveProfiles = (profiles: BankProfile[]) => {
    workspace.setProfiles(profiles);
    void workspace.saveConfig('Profiles', profiles, api.saveProfiles);
  };
  return <section className="panel bank-profiles-panel">
    <div className="panel-title"><div><h2>Bank profiles</h2><p>Describe how to read each bank's CSV export. Imports pick one per file.</p></div><button className="button primary" onClick={addProfile}>＋ Add profile</button></div>
    <JsonEditor key={JSON.stringify(workspace.profiles)} value={workspace.profiles} onSave={saveProfiles} panel={false} />
    <div className="bank-profile-test">
      <div className="import-label"><span className="import-icon">✓</span><div><strong>Test parse</strong><small>Save profile changes first, then choose a sample CSV to preview normalized rows.</small></div></div>
      <select value={workspace.profileName} onChange={event => workspace.setProfileName(event.target.value)}><option value="">Select profile</option>{workspace.profiles.map(profile => <option key={profile.name}>{profile.name}</option>)}</select>
      <label className="button secondary file-button">Choose sample<input type="file" accept=".csv,text/csv" onChange={event => void workspace.testProfile(event.target.files?.[0])} /></label>
    </div>
    {workspace.profileTest && <div className="bank-profile-preview"><h2>Parse preview</h2><p>{workspace.profileTest.rows.length} normalized rows · {workspace.profileTest.errors.length} parse errors</p><DataTable panel={false} rows={workspace.profileTest.rows.slice(0, 10).map(row => ({ date: row.date, amount: row.amount, currency: row.currency, type: row.type, rawDescription: row.rawDescription, category: row.category }))} />{workspace.profileTest.errors.map((issue, index) => <div className="warning" key={index}>Line {issue.lineNumber}: {issue.message}</div>)}</div>}
  </section>;
}
