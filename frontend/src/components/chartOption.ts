import type { EChartsOption } from 'echarts';
import type { AnalysisRow } from '../types';
import type { ChartType } from '../app/useWorkspace';

export const analysisTypeColors = {
  expense: '#497c62',
  income: '#c16d4a',
} as const;

const pieTypePalettes = {
  expense: ['#315d49', '#497c62', '#6d9a7e', '#91b69c', '#b9d0bd', '#d6e3d9', '#3f6a54', '#7eaa8e', '#a5c3af'],
  income: ['#984c31', '#b86b42', '#d08a5c', '#e0a97f', '#edc7a7', '#f3dbc7', '#a85b39', '#c87a50', '#db9a6d'],
} as const;

export function chartOption(rows: AnalysisRow[], chartType: ChartType, groupBy = 'category'): EChartsOption {
  if (chartType === 'pie') {
    const unavailableReason = pieUnavailableReason(rows);
    if (unavailableReason) {
      return { title: { text: unavailableReason, left: 'center' }, series: [] };
    }
    return {
      tooltip: { trigger: 'item' },
      legend: { bottom: 0 },
      series: [{ type: 'pie', radius: ['38%', '68%'], data: rows.map((row, index) => ({
        name: groupBy === 'type' ? row.label : `${row.label} · ${row.type === 'expense' ? 'spending' : 'income'}`,
        value: row.amount,
        itemStyle: { color: pieTypePalettes[row.type][index % pieTypePalettes[row.type].length] },
      })) }],
    };
  }
  const categories = [...new Set(rows.map(row => row.label))];
  const years = new Set(rows.map(row => row.year));
  const currencies = new Set(rows.map(row => row.currency));
  const segments = [...new Map(rows.map(row => [seriesKey(row, groupBy), {
    type: row.type,
    year: groupBy === 'year' ? null : row.year,
    currency: groupBy === 'currency' ? null : row.currency,
  }])).values()];
  return {
    tooltip: { trigger: 'axis' },
    legend: segments.length > 1 ? { bottom: 0 } : undefined,
    grid: { left: 48, right: 20, top: 24, bottom: 52 },
    xAxis: { type: 'category', data: categories, axisLabel: { rotate: 20 } },
    yAxis: { type: 'value' },
    series: segments.map(segment => {
      const segmentRows = rows.filter(row => seriesKey(row, groupBy) === seriesKey(segment, groupBy));
      const byCategory = new Map(segmentRows.map(row => [row.label, row.amount]));
      const name = seriesName(segment, groupBy, years.size > 1, currencies.size > 1);
      const color = analysisTypeColors[segment.type];
      return chartType === 'line'
        ? {
          name,
          type: 'line',
          data: categories.map(category => byCategory.get(category) ?? null),
          smooth: true,
          itemStyle: { color },
          lineStyle: { color },
        }
        : {
          name,
          type: 'bar',
          data: categories.map(category => byCategory.get(category) ?? null),
          itemStyle: { color },
          ...(chartType === 'stacked_bar' ? { stack: seriesKey(segment, groupBy) } : {}),
        };
    }),
  };
}

type ChartSegment = { type: AnalysisRow['type']; year: number | null; currency: string | null };

function seriesKey(row: Pick<AnalysisRow, 'type' | 'year' | 'currency'> | ChartSegment, groupBy: string): string {
  return [row.type, groupBy === 'year' ? '' : row.year, groupBy === 'currency' ? '' : row.currency].join('\u001f');
}

function seriesName(segment: ChartSegment, groupBy: string, multipleYears: boolean, multipleCurrencies: boolean): string {
  const parts = [segment.type === 'expense' ? 'Spending' : 'Income'];
  if (segment.year !== null && multipleYears && groupBy !== 'year') parts.push(String(segment.year));
  if (segment.currency !== null && multipleCurrencies && groupBy !== 'currency') parts.push(segment.currency);
  return parts.join(' · ');
}

export function pieHasNegativeValues(rows: AnalysisRow[]): boolean {
  return rows.some(row => row.amount < 0);
}

export function pieUnavailableReason(rows: AnalysisRow[]): string | null {
  if (pieHasNegativeValues(rows)) {
    return 'This result contains a negative value. Pie charts cannot represent negative net spending or income without hiding or changing its sign.';
  }
  if (new Set(rows.map(row => row.type)).size > 1) {
    return 'This result includes both spending and income. Filter to one type so the pie does not combine different measures in one share denominator.';
  }
  if (new Set(rows.map(row => row.year)).size > 1) {
    return 'This result spans multiple years. Filter to one year so the pie does not compare shares against a combined annual denominator.';
  }
  if (new Set(rows.map(row => row.currency)).size > 1) {
    return 'This result includes multiple currencies. Filter to one currency so the pie does not combine values without conversion.';
  }
  return null;
}
