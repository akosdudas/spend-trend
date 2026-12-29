import type { Workspace } from '../../app/useWorkspace';
import { BankProfiles } from './BankProfiles';
import { GlobalGroups } from './GlobalGroups';

export function SettingsScreen({ workspace }: {
  workspace: Pick<Workspace, 'info' | 'profiles' | 'setProfiles' | 'profileName' | 'setProfileName' | 'profileTest' | 'testProfile' | 'saveConfig' | 'globalGroups' | 'years' | 'saveGlobalGroups'>;
}) {
  return <>
    <section className="panel settings-card"><div><h2>Data folder</h2><p>All configuration and spending files stay on this machine.</p></div><code>{workspace.info?.dataHome ?? 'No data home configured'}</code><div className="settings-note">To choose a folder, set <code>SPEND_TREND_HOME</code> or launch with <code>--data-dir &lt;path&gt;</code>.</div></section>
    <GlobalGroups workspace={workspace} />
    <BankProfiles workspace={workspace} />
  </>;
}
