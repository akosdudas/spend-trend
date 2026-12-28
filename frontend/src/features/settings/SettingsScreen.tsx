import type { Workspace } from '../../app/useWorkspace';
import { PageHeader } from '../../components/common';

export function SettingsScreen({ workspace }: {
  workspace: Pick<Workspace, 'info' | 'year' | 'years' | 'locked' | 'selectYear' | 'lockYear' | 'unlockYear'>;
}) {
  return <>
    <PageHeader title="Settings" subtitle="Local storage and year locking." />
    <section className="panel settings-card"><div><h2>Data folder</h2><p>All configuration and spending files stay on this machine.</p></div><code>{workspace.info?.dataHome ?? 'No data home configured'}</code><div className="settings-note">To choose a folder, set <code>SPEND_TREND_HOME</code> or launch with <code>--data-dir &lt;path&gt;</code>.</div></section>
    <section className="panel settings-card"><div><h2>Year locking</h2><p>Locking makes a year read-only. Unlock it to edit again.</p>{workspace.locked && <p className="muted">{workspace.year} is locked.</p>}</div><div className="inline-actions"><select value={workspace.year} onChange={event => void workspace.selectYear(Number(event.target.value))}>{workspace.years.map(year => <option key={year.year} value={year.year}>{year.locked ? `${year.year} (locked)` : year.year}</option>)}</select><button className="button secondary" disabled={workspace.locked} onClick={() => void workspace.lockYear()}>Lock year</button><button className="button secondary" disabled={!workspace.locked} onClick={() => void workspace.unlockYear()}>Unlock year</button></div></section>
  </>;
}
