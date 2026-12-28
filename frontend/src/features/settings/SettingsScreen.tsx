import type { Workspace } from '../../app/useWorkspace';
import { PageHeader } from '../../components/common';

export function SettingsScreen({ workspace }: {
  workspace: Pick<Workspace, 'info' | 'year' | 'years' | 'setYear' | 'closeYear' | 'reopenYear'>;
}) {
  return <>
    <PageHeader title="Settings" subtitle="Local storage and year lifecycle." />
    <section className="panel settings-card"><div><h2>Data folder</h2><p>All configuration and spending files stay on this machine.</p></div><code>{workspace.info?.dataHome ?? 'No data home configured'}</code><div className="settings-note">To choose a folder, set <code>SPEND_TREND_HOME</code> or launch with <code>--data-dir &lt;path&gt;</code>.</div></section>
    <section className="panel settings-card"><div><h2>Year lifecycle</h2><p>Closing summarizes a year and freezes its current category group mapping.</p></div><div className="inline-actions"><select value={workspace.year} onChange={event => workspace.setYear(Number(event.target.value))}>{workspace.years.map(year => <option key={year.year} value={year.year}>{year.year}</option>)}</select><button className="button secondary" onClick={() => void workspace.closeYear()}>Close year</button><button className="button secondary" onClick={() => void workspace.reopenYear()}>Reopen year</button></div></section>
  </>;
}
