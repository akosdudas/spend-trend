import type { Screen } from '../../app/screens';
import type { Workspace } from '../../app/useWorkspace';
import { Empty, Metric } from '../../components/common';
import { AnalysisChart } from '../../components/AnalysisChart';
import type { AnalysisFilterField, AnalysisFilters } from '../../types';

const analysisFilterFields: AnalysisFilterField[] = ['year', 'type', 'category', 'group', 'merchant', 'currency'];

function viewFilters(saved: Record<string, unknown> | undefined): AnalysisFilters {
  const filters: AnalysisFilters = {};
  for (const field of analysisFilterFields) {
    const value = saved?.[field];
    const values = Array.isArray(value)
      ? value.filter((item): item is string => typeof item === 'string')
      : typeof value === 'string' ? [value] : [];
    if (values.length) {
      filters[field] = field === 'year'
        ? values.map(item => item === 'current' ? String(new Date().getFullYear()) : item)
        : values;
    }
  }
  return filters;
}

export function DashboardScreen({ workspace, setScreen }: {
  workspace: Pick<Workspace, 'dashboardSpending' | 'dashboardView' | 'rows' | 'needsAttention' | 'year' | 'info' | 'views' | 'setAnalysisFilters' | 'setGroupBy' | 'setChartType' | 'setEditingViewIndex' | 'setEditingDashboardView' | 'runAnalysis'>;
  setScreen: (screen: Screen) => void;
}) {
  const dashboardGroupBy = workspace.dashboardView.groupBy?.[0] ?? 'category';
  const savedViews = workspace.views
    .map((view, index) => ({ view, index }))
    .filter(({ view }) => !view.builtIn);
  const editBuiltInSpending = (chartOverride?: 'bar') => {
    const dimension = workspace.dashboardView.groupBy?.[0] ?? 'category';
    const filters = viewFilters(workspace.dashboardView.filters);
    workspace.setEditingViewIndex(null);
    workspace.setEditingDashboardView(true);
    workspace.setGroupBy(dimension);
    workspace.setAnalysisFilters(filters);
    workspace.setChartType(chartOverride ?? workspace.dashboardView.chart ?? 'bar');
    setScreen('Analyze');
    void workspace.runAnalysis(dimension, filters);
  };
  return <>
    <div className="metric-row"><Metric label="CURRENT YEAR" value={String(workspace.year)} hint={`${workspace.rows.length.toLocaleString()} transactions`} /><Metric label="NEEDS ATTENTION" value={String(workspace.needsAttention)} hint="uncategorized rows" /><Metric label="DATA HOME" value={workspace.info?.configured ? 'Connected' : 'Not set'} hint={workspace.info?.dataHome ?? workspace.info?.pointerFile ?? ''} /></div>
    <div className="panel-title"><div><h2>{workspace.dashboardView.name}</h2><p>Built-in dashboard visualization.</p></div><button className="button secondary" onClick={() => editBuiltInSpending()}>Edit visualization ↗</button></div>
    <AnalysisChart rows={workspace.dashboardSpending} chartType={workspace.dashboardView.chart ?? 'bar'} groupBy={dashboardGroupBy} height={330} onUseBar={() => editBuiltInSpending('bar')} />
    <section className="panel"><h2>Saved views</h2>{savedViews.length ? <div className="view-list">{savedViews.map(({ view, index }) => <button key={`${view.name}-${index}`} className="view-link" aria-label={`Edit saved view ${view.name}`} onClick={() => { const dimension = view.groupBy?.[0] ?? 'category'; const filters = viewFilters(view.filters); workspace.setEditingViewIndex(index); workspace.setEditingDashboardView(false); workspace.setGroupBy(dimension); workspace.setAnalysisFilters(filters); workspace.setChartType(view.chart ?? 'bar'); setScreen('Analyze'); void workspace.runAnalysis(dimension, filters); }}><span className="view-dot">↗</span><span>{view.name}</span><small>Edit view · {(view.groupBy ?? ['category']).join(' × ')}</small></button>)}</div> : <Empty>No saved views yet. Build one in Analyze.</Empty>}</section>
  </>;
}
