import { useEffect } from 'react';
import type { Workspace } from '../../app/useWorkspace';
import { BankProfiles } from './BankProfiles';
import { GlobalGroups } from './GlobalGroups';

export function SettingsScreen({ workspace }: {
  workspace: Pick<Workspace, 'info' | 'profiles' | 'saveProfiles' | 'testBankProfile' | 'globalGroups' | 'years' | 'saveGlobalGroups' | 'settings' | 'loadSettings' | 'saveSettings' | 'busy'>;
}) {
  useEffect(() => { void workspace.loadSettings(); }, [workspace.loadSettings]);

  return <>
    <section className="panel settings-card"><div><h2>Data folder</h2><p>All configuration and spending files stay on this machine.</p></div><code>{workspace.info?.dataHome ?? 'No data home configured'}</code><div className="settings-note">To choose a folder, set <code>SPEND_TREND_HOME</code> or launch with <code>--data-dir &lt;path&gt;</code>.</div></section>
    <section className="panel settings-card">
      <div><h2>Opposite-pair skipping</h2><p>Mark both rows as Skip when CSVs are staged together.</p></div>
      <label className="settings-toggle"><input
        type="checkbox"
        checked={workspace.settings.autoSkipOppositePairs !== false}
        disabled={workspace.busy}
        onChange={event => void workspace.saveSettings({ ...workspace.settings, autoSkipOppositePairs: event.target.checked })}
      />Enabled</label>
      <div className="settings-note">On by default. Matches opposite, nonzero amounts that sum to zero with exactly equal currency, dated 0–3 days apart. Account, description, type, and category are not compared, so payments and refunds can match. Each row is used at most once; closest dates win, then staged order. Only files in the current Stage operation are checked. Matched rows stay editable in Staged and are discarded at commit; committed years and analysis are never changed.</div>
    </section>
    <GlobalGroups workspace={workspace} />
    <BankProfiles workspace={workspace} />
  </>;
}
