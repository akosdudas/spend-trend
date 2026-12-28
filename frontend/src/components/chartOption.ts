import type { EChartsOption } from 'echarts';
import type { AnalysisRow } from '../types';
import type { ChartType } from '../app/useWorkspace';

export function chartOption(rows: AnalysisRow[], chartType: ChartType): EChartsOption {
  if (chartType === 'pie') {
    return {
      tooltip: { trigger: 'item' },
      legend: { bottom: 0 },
      series: [{ type: 'pie', radius: ['38%', '68%'], data: rows.map(row => ({ name: row.label, value: row.amount })) }],
    };
  }
  return {
    tooltip: { trigger: 'axis' },
    grid: { left: 48, right: 20, top: 24, bottom: 52 },
    xAxis: { type: 'category', data: rows.map(row => row.label), axisLabel: { rotate: 20 } },
    yAxis: { type: 'value' },
    series: [chartType === 'line'
      ? { type: 'line', data: rows.map(row => row.amount), smooth: true, itemStyle: { color: '#497c62' } }
      : { type: 'bar', data: rows.map(row => row.amount), itemStyle: { color: '#497c62' } }],
  };
}
