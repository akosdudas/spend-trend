import ReactECharts from 'echarts-for-react';
import { chartOption, pieUnavailableReason } from './chartOption';
import type { AnalysisRow } from '../types';
import type { ChartType } from '../app/useWorkspace';

export function AnalysisChart({ rows, chartType, groupBy = 'category', onUseBar, height = 420 }: {
  rows: AnalysisRow[];
  chartType: ChartType;
  groupBy?: string;
  onUseBar: () => void;
  height?: number;
}) {
  const pieReason = chartType === 'pie' ? pieUnavailableReason(rows) : null;
  if (pieReason) {
    return <section className="panel pie-unavailable-notice" role="alert">
      <h2>Pie chart unavailable</h2>
      <p>{pieReason}</p>
      <p>Filter to a single type, year, and currency, or use another chart type.</p>
      <button className="button secondary" onClick={onUseBar}>Show as bar chart</button>
    </section>;
  }
  return <section className="panel"><ReactECharts option={chartOption(rows, chartType, groupBy)} style={{ height }} /></section>;
}
