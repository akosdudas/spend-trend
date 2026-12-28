import ReactECharts from 'echarts-for-react';
import type { Screen } from '../../app/screens';
import type { Workspace } from '../../app/useWorkspace';
import { Empty, Metric, PageHeader } from '../../components/common';
import { chartOption } from '../../components/chartOption';

export function DashboardScreen({ workspace, setScreen }: {
  workspace: Pick<Workspace, 'analysis' | 'chartType' | 'groupBy' | 'rows' | 'needsAttention' | 'year' | 'info' | 'views' | 'setGroupBy' | 'setChartType' | 'runAnalysis'>;
  setScreen: (screen: Screen) => void;
}) {
  const option = chartOption(workspace.analysis, workspace.chartType);
  return <>
    <PageHeader title="Dashboard" subtitle="Your household spending, at a glance." />
    <div className="metric-row"><Metric label="CURRENT YEAR" value={String(workspace.year)} hint={`${workspace.rows.length.toLocaleString()} transactions`} /><Metric label="NEEDS ATTENTION" value={String(workspace.needsAttention)} hint="uncategorized rows" /><Metric label="DATA HOME" value={workspace.info?.configured ? 'Connected' : 'Not set'} hint={workspace.info?.dataHome ?? workspace.info?.pointerFile ?? ''} /></div>
    <section className="panel"><div className="panel-title"><div><h2>Spending by category</h2><p>All available years grouped by {workspace.groupBy}.</p></div><button className="button secondary" onClick={() => setScreen('Analyze')}>Open analysis ↗</button></div><ReactECharts option={option} style={{ height: 330 }} /></section>
    <section className="panel"><h2>Saved views</h2>{workspace.views.length ? <div className="view-list">{workspace.views.map((view, index) => <button key={`${view.name}-${index}`} className="view-link" onClick={() => { const dimension = view.groupBy?.[0] ?? 'category'; workspace.setGroupBy(dimension); workspace.setChartType(view.chart ?? 'bar'); setScreen('Analyze'); void workspace.runAnalysis(dimension); }}><span className="view-dot">↗</span><span>{view.name}</span><small>{(view.groupBy ?? ['category']).join(' × ')}</small></button>)}</div> : <Empty>No saved views yet. Build one in Analyze.</Empty>}</section>
  </>;
}
