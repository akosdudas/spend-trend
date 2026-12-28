import ReactECharts from 'echarts-for-react';
import type { SavedView } from '../../types';
import type { Workspace } from '../../app/useWorkspace';
import { DataTable, PageHeader } from '../../components/common';
import { chartOption } from '../../components/chartOption';

export function AnalyzeScreen({ workspace }: {
  workspace: Pick<Workspace, 'analysis' | 'chartType' | 'groupBy' | 'year' | 'setGroupBy' | 'setChartType' | 'runAnalysis' | 'saveView'>;
}) {
  const option = chartOption(workspace.analysis, workspace.chartType);
  const saveView = () => {
    const name = window.prompt('Name this view');
    if (!name?.trim()) return;
    void workspace.saveView({
      name: name.trim(), width: 'half', chart: workspace.chartType,
      groupBy: [workspace.groupBy], measure: 'sum', filters: {},
    });
  };
  return <>
    <PageHeader title="Analyze" subtitle="Explore spending by category, group, merchant, month, year, or currency." />
    <section className="panel controls-panel"><label>Group by<select value={workspace.groupBy} onChange={event => { workspace.setGroupBy(event.target.value); void workspace.runAnalysis(event.target.value); }}><option>category</option><option>group</option><option>merchant</option><option>month</option><option>year</option><option>currency</option><option>type</option></select></label><label>Chart<select value={workspace.chartType} onChange={event => workspace.setChartType(event.target.value as NonNullable<SavedView['chart']>)}><option value="bar">Bar</option><option value="line">Line</option><option value="pie">Pie</option><option value="table">Table</option></select></label><label>Year<select value={workspace.year} onChange={() => undefined}><option value={workspace.year}>All years</option></select></label><button className="button primary" onClick={saveView}>Save as view</button></section>
    {workspace.chartType === 'table' ? <DataTable rows={workspace.analysis.map(row => ({ label: row.label, amount: row.amount, currency: row.currency, year: row.year }))} /> : <section className="panel"><ReactECharts option={option} style={{ height: 420 }} /></section>}
  </>;
}
