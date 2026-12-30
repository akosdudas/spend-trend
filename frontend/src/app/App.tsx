import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { useWorkspace } from './useWorkspace';
import { screens, type Screen } from './screens';
import { AnalyzeScreen } from '../features/analysis/AnalyzeScreen';
import { DashboardScreen } from '../features/dashboard/DashboardScreen';
import { TransactionsScreen } from '../features/transactions/TransactionsScreen';
import { RulesScreen } from '../features/rules/RulesScreen';
import { SettingsScreen } from '../features/settings/SettingsScreen';

export default function App() {
  const workspace = useWorkspace();
  const [screen, setScreen] = useState<Screen>('Dashboard');

  useEffect(() => {
    if (!workspace.error) return;
    const timeout = window.setTimeout(() => workspace.setError(''), 8000);
    return () => window.clearTimeout(timeout);
  }, [workspace.error, workspace.setError]);

  useEffect(() => {
    if (!workspace.notice) return;
    const timeout = window.setTimeout(() => workspace.setNotice(''), 5000);
    return () => window.clearTimeout(timeout);
  }, [workspace.notice, workspace.setNotice]);

  let content: ReactNode;
  if (workspace.info && !workspace.info.configured) {
    content = <><section className="panel settings-card"><div><h2>Configure local files</h2><p>Set SPEND_TREND_HOME or pass --data-dir when starting the app.</p></div><code>{workspace.info.pointerFile ?? 'Application Support/spend-trend/location'}</code><div className="settings-note">Create the folder with config/ and data/ directories, then write its absolute path to the pointer file above. You can also launch from a terminal with <code>--data-dir /path/to/data-home</code>.</div></section></>;
  } else {
    switch (screen) {
      case 'Dashboard': content = <DashboardScreen workspace={workspace} setScreen={setScreen} />; break;
      case 'Analyze': content = <AnalyzeScreen workspace={workspace} />; break;
      case 'Transactions': content = <TransactionsScreen workspace={workspace} />; break;
      case 'Rules': content = <RulesScreen workspace={workspace} />; break;
      case 'Settings': content = <SettingsScreen workspace={workspace} />; break;
    }
  }

  return <div className="app-shell">
    <aside className="sidebar">
      <div className="brand"><div className="brand-mark">€</div><div><strong>spend-trend</strong></div></div>
      <nav>{screens.map(item => <button key={item.name} className={`nav-item ${screen === item.name ? 'active' : ''}`} onClick={() => { if (item.name === 'Analyze' && screen !== 'Analyze') { workspace.setEditingViewIndex(null); workspace.setEditingDashboardView(false); } setScreen(item.name); }}><span className="nav-icon">{item.icon}</span>{item.name}{item.name === 'Transactions' && workspace.needsAttention > 0 && <span className="nav-badge">{workspace.needsAttention}</span>}</button>)}</nav>
    </aside>
    <main className="main"><div className="content">{workspace.busy && <div className="busy-line" />}{workspace.error && <div className="toast error-toast" role="alert">{workspace.error}<button onClick={() => workspace.setError('')}>×</button></div>}{workspace.notice && <div className="toast success-toast">{workspace.notice}<button onClick={() => workspace.setNotice('')}>×</button></div>}{content}</div></main>
  </div>;
}
