import { useState } from 'react';
import type { ReactNode } from 'react';
import { useWorkspace } from './useWorkspace';
import { screens, type Screen } from './screens';
import { PageHeader } from '../components/common';
import { AnalyzeScreen } from '../features/analysis/AnalyzeScreen';
import { DashboardScreen } from '../features/dashboard/DashboardScreen';
import { DataScreen } from '../features/data/DataScreen';
import { GroupsScreen } from '../features/groups/GroupsScreen';
import { HistoricalScreen } from '../features/historical/HistoricalScreen';
import { ProfilesScreen } from '../features/profiles/ProfilesScreen';
import { RulesScreen } from '../features/rules/RulesScreen';
import { SettingsScreen } from '../features/settings/SettingsScreen';

export default function App() {
  const workspace = useWorkspace();
  const [screen, setScreen] = useState<Screen>('Dashboard');

  let content: ReactNode;
  if (workspace.info && !workspace.info.configured) {
    content = <><PageHeader title="Choose a data home" subtitle="The app uses the existing CSV and JSON files in a folder outside this repo." /><section className="panel settings-card"><div><h2>Configure local files</h2><p>Set SPEND_TREND_HOME or pass --data-dir when starting the app.</p></div><code>{workspace.info.pointerFile ?? 'Application Support/spend-trend/location'}</code><div className="settings-note">Create the folder with config/ and data/ directories, then write its absolute path to the pointer file above. You can also launch from a terminal with <code>--data-dir /path/to/data-home</code>.</div></section></>;
  } else {
    switch (screen) {
      case 'Dashboard': content = <DashboardScreen workspace={workspace} setScreen={setScreen} />; break;
      case 'Analyze': content = <AnalyzeScreen workspace={workspace} />; break;
      case 'Data': content = <DataScreen workspace={workspace} />; break;
      case 'Profiles': content = <ProfilesScreen workspace={workspace} />; break;
      case 'Rules': content = <RulesScreen workspace={workspace} />; break;
      case 'Groups': content = <GroupsScreen workspace={workspace} />; break;
      case 'Historical': content = <HistoricalScreen workspace={workspace} />; break;
      case 'Settings': content = <SettingsScreen workspace={workspace} />; break;
    }
  }

  return <div className="app-shell">
    <aside className="sidebar">
      <div className="brand"><div className="brand-mark">€</div><div><strong>spend-trend</strong><small>PERSONAL FINANCE</small></div></div>
      <div className="nav-label">WORKSPACE</div>
      <nav>{screens.map(item => <button key={item.name} className={`nav-item ${screen === item.name ? 'active' : ''}`} onClick={() => setScreen(item.name)}><span className="nav-icon">{item.icon}</span>{item.name}{item.name === 'Data' && workspace.needsAttention > 0 && <span className="nav-badge">{workspace.needsAttention}</span>}</button>)}</nav>
      <div className="sidebar-bottom"><span className="status-dot" /> Local files only</div>
    </aside>
    <main className="main"><div className="content">{workspace.busy && <div className="busy-line" />}{workspace.error && <div className="toast error-toast" role="alert">{workspace.error}<button onClick={() => workspace.setError('')}>×</button></div>}{workspace.notice && <div className="toast success-toast">{workspace.notice}<button onClick={() => workspace.setNotice('')}>×</button></div>}{content}</div></main>
  </div>;
}
