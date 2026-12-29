import assert from 'node:assert/strict';
import test from 'node:test';
import { analysisTypeColors, chartOption, pieHasNegativeValues, pieUnavailableReason } from '../src/components/chartOption.ts';
import type { AnalysisRow } from '../src/types.ts';

const mixedRows: AnalysisRow[] = [
  { label: 'Shared', type: 'expense', amount: 80, currency: 'EUR', year: 2025 },
  { label: 'Shared', type: 'income', amount: 30, currency: 'EUR', year: 2025 },
];

test('mixed types with the same label remain separate chart series', () => {
  const option = chartOption(mixedRows, 'bar') as { series: Array<{ name: string; data: number[]; itemStyle: { color: string } }> };
  assert.deepEqual(option.series.map(series => series.name), ['Spending', 'Income']);
  assert.deepEqual(option.series.map(series => series.data), [[80], [30]]);
  assert.deepEqual(option.series.map(series => series.itemStyle.color), [analysisTypeColors.expense, analysisTypeColors.income]);
});

test('single-segment bar labels show only the requested group-by value', () => {
  const rows = [{ label: 'groceries', type: 'expense' as const, amount: 42, currency: 'EUR', year: 2025 }];
  const option = chartOption(rows, 'bar', 'category') as {
    xAxis: { data: string[] };
    series: Array<{ name: string; data: number[]; itemStyle: { color: string } }>;
  };
  assert.deepEqual(option.xAxis.data, ['groceries']);
  assert.deepEqual(option.series.map(series => series.name), ['Spending']);
  assert.deepEqual(option.series.map(series => series.data), [[42]]);
  assert.equal(option.series[0].itemStyle.color, analysisTypeColors.expense);
});

test('line colors stay type-based, including a single-type income result', () => {
  const mixed = chartOption(mixedRows, 'line', 'category') as {
    series: Array<{ name: string; itemStyle: { color: string }; lineStyle: { color: string } }>;
  };
  assert.deepEqual(mixed.series.map(series => series.lineStyle.color), [analysisTypeColors.expense, analysisTypeColors.income]);
  assert.deepEqual(mixed.series.map(series => series.name), ['Spending', 'Income']);

  const incomeOnly = chartOption([mixedRows[1]], 'line', 'category') as {
    series: Array<{ name: string; lineStyle: { color: string } }>;
  };
  assert.equal(incomeOnly.series[0].name, 'Income');
  assert.equal(incomeOnly.series[0].lineStyle.color, analysisTypeColors.income);
});

test('multi-year category charts retain one series per year without decorating axis labels', () => {
  const rows: AnalysisRow[] = [
    { label: 'groceries', type: 'expense', amount: 10, currency: 'EUR', year: 2024 },
    { label: 'groceries', type: 'expense', amount: 20, currency: 'EUR', year: 2025 },
  ];
  const option = chartOption(rows, 'bar', 'category') as {
    xAxis: { data: string[] };
    series: Array<{ name: string; data: Array<number | null> }>;
  };
  assert.deepEqual(option.xAxis.data, ['groceries']);
  assert.deepEqual(option.series.map(series => series.name), ['Spending · 2024', 'Spending · 2025']);
  assert.deepEqual(option.series.map(series => series.data), [[10], [20]]);
});

test('multi-currency category charts keep currency values distinct', () => {
  const rows: AnalysisRow[] = [
    { label: 'groceries', type: 'expense', amount: 10, currency: 'EUR', year: 2025 },
    { label: 'groceries', type: 'expense', amount: 20, currency: 'USD', year: 2025 },
  ];
  const option = chartOption(rows, 'bar', 'category') as {
    xAxis: { data: string[] };
    series: Array<{ name: string; data: Array<number | null> }>;
  };
  assert.deepEqual(option.xAxis.data, ['groceries']);
  assert.deepEqual(option.series.map(series => series.name), ['Spending · EUR', 'Spending · USD']);
  assert.deepEqual(option.series.map(series => series.data), [[10], [20]]);
});

test('year and currency group-by values stay on the axis, not redundantly in series names', () => {
  const rows: AnalysisRow[] = [
    { label: '2024', type: 'expense', amount: 10, currency: 'EUR', year: 2024 },
    { label: '2025', type: 'expense', amount: 20, currency: 'EUR', year: 2025 },
  ];
  const byYear = chartOption(rows, 'line', 'year') as {
    xAxis: { data: string[] };
    series: Array<{ name: string; data: Array<number | null>; lineStyle: { color: string } }>;
  };
  assert.deepEqual(byYear.xAxis.data, ['2024', '2025']);
  assert.deepEqual(byYear.series.map(series => series.name), ['Spending']);
  assert.deepEqual(byYear.series[0].data, [10, 20]);
  assert.equal(byYear.series[0].lineStyle.color, analysisTypeColors.expense);

  const byCurrency = chartOption([
    { ...rows[0], label: 'EUR', currency: 'EUR' },
    { ...rows[1], label: 'USD', currency: 'USD' },
  ], 'bar', 'currency') as { xAxis: { data: string[] }; series: Array<{ name: string }> };
  assert.deepEqual(byCurrency.xAxis.data, ['EUR', 'USD']);
  assert.deepEqual(byCurrency.series.map(series => series.name), ['Spending · 2024', 'Spending · 2025']);
});

test('year-grouped chart preserves each legacy/open year value on the year axis', () => {
  const rows: AnalysisRow[] = [
    { label: '2022', type: 'expense', amount: 5, currency: 'EUR', year: 2022 },
    { label: '2023', type: 'expense', amount: 7, currency: 'EUR', year: 2023 },
    { label: '2024', type: 'expense', amount: 11, currency: 'EUR', year: 2024 },
  ];
  const option = chartOption(rows, 'bar', 'year') as {
    xAxis: { data: string[] };
    series: Array<{ name: string; data: Array<number | null> }>;
  };
  assert.deepEqual(option.xAxis.data, ['2022', '2023', '2024']);
  assert.deepEqual(option.series.map(series => series.name), ['Spending']);
  assert.deepEqual(option.series[0].data, [5, 7, 11]);
});

test('pie charts flag negative values without changing the value', () => {
  const rows = [{ ...mixedRows[0], amount: -12 }];
  assert.equal(pieHasNegativeValues(rows), true);
  assert.match(pieUnavailableReason(rows) ?? '', /negative value/);
  const option = chartOption(rows, 'pie') as { title: { text: string }; series: unknown[] };
  assert.match(option.title.text, /negative value/);
  assert.deepEqual(option.series, []);
  assert.equal(pieHasNegativeValues(mixedRows), false);
});

test('pie charts refuse mixed types instead of combining spending and income shares', () => {
  assert.match(pieUnavailableReason(mixedRows) ?? '', /both spending and income/);
  assert.equal(pieUnavailableReason([mixedRows[0]]), null);
  const option = chartOption(mixedRows, 'pie') as { series: unknown[] };
  assert.deepEqual(option.series, []);
});

test('pie charts refuse mixed currencies and years instead of combining denominators', () => {
  const oneType = [mixedRows[0]];
  assert.match(pieUnavailableReason([
    oneType[0], { ...oneType[0], label: 'Other', currency: 'USD' },
  ]) ?? '', /multiple currencies/);
  assert.match(pieUnavailableReason([
    oneType[0], { ...oneType[0], label: 'Other', year: 2024 },
  ]) ?? '', /multiple years/);
});

test('pie category slices use distinct shades from the consistent type palette', () => {
  const rows: AnalysisRow[] = [
    { label: 'groceries', type: 'expense', amount: 10, currency: 'EUR', year: 2025 },
    { label: 'rent', type: 'expense', amount: 20, currency: 'EUR', year: 2025 },
  ];
  const option = chartOption(rows, 'pie', 'category') as {
    series: Array<{ data: Array<{ name: string; itemStyle: { color: string } }> }>;
  };
  assert.deepEqual(option.series[0].data.map(item => item.name), ['groceries · spending', 'rent · spending']);
  assert.deepEqual(option.series[0].data.map(item => item.itemStyle.color), ['#315d49', '#497c62']);

  const incomeOption = chartOption(rows.map(row => ({ ...row, type: 'income' as const })), 'pie', 'category') as {
    series: Array<{ data: Array<{ name: string; itemStyle: { color: string } }> }>;
  };
  assert.deepEqual(incomeOption.series[0].data.map(item => item.name), ['groceries · income', 'rent · income']);
  assert.deepEqual(incomeOption.series[0].data.map(item => item.itemStyle.color), ['#984c31', '#b86b42']);
});

test('stacked bars keep expense and income in distinct stacks', () => {
  const option = chartOption(mixedRows, 'stacked_bar') as unknown as {
    series: Array<{ name: string; stack?: string; itemStyle: { color: string } }>;
  };
  assert.deepEqual(option.series.map(series => series.name), ['Spending', 'Income']);
  assert.equal(new Set(option.series.map(series => series.stack)).size, 2);
  assert.deepEqual(option.series.map(series => series.itemStyle.color), [analysisTypeColors.expense, analysisTypeColors.income]);
});

test('stacked bars never share a stack across year or currency segments', () => {
  const rows: AnalysisRow[] = [
    { label: 'groceries', type: 'expense', amount: 1, currency: 'EUR', year: 2024 },
    { label: 'groceries', type: 'expense', amount: 2, currency: 'USD', year: 2024 },
    { label: 'groceries', type: 'expense', amount: 3, currency: 'EUR', year: 2025 },
    { label: 'groceries', type: 'expense', amount: 4, currency: 'USD', year: 2025 },
  ];
  const option = chartOption(rows, 'stacked_bar', 'category') as unknown as {
    series: Array<{ name: string; stack: string; data: Array<number | null> }>;
  };
  assert.equal(new Set(option.series.map(series => series.stack)).size, 4);
  assert.deepEqual(option.series.map(series => series.name), [
    'Spending · 2024 · EUR', 'Spending · 2024 · USD', 'Spending · 2025 · EUR', 'Spending · 2025 · USD',
  ]);
  assert.deepEqual(option.series.map(series => series.data), [[1], [2], [3], [4]]);
});
