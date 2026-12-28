import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { EChartsOption } from 'echarts';
import ReactECharts from 'echarts-for-react';
import { flexRender, getCoreRowModel, useReactTable, type ColumnDef } from '@tanstack/react-table';
import { api, errorText } from './api';
import type { AnalysisRow, AppInfo, BankProfile, CategoryRule, HistoricalSummary, ParseError, ParseResult, SavedView, Transaction, YearInfo, GroupMap } from './types';

type Screen = 'Dashboard' | 'Analyze' | 'Data' | 'Profiles' | 'Rules' | 'Groups' | 'Historical' | 'Settings';
const screens: Array<{ name: Screen; icon: string }> = [
  { name: 'Dashboard', icon: '▦' }, { name: 'Analyze', icon: '⌕' }, { name: 'Data', icon: '▤' },
  { name: 'Profiles', icon: '◉' }, { name: 'Rules', icon: '⌘' }, { name: 'Groups', icon: '◎' },
  { name: 'Historical', icon: '◷' }, { name: 'Settings', icon: '⚙' },
];
const emptyTransaction = (): Transaction => ({ date: new Date().toISOString().slice(0, 10), amount: '0', currency: 'EUR', type: 'expense', rawDescription: '', category: '', notes: '' });

export default function App() {
  const [screen, setScreen] = useState<Screen>('Dashboard');
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [years, setYears] = useState<YearInfo[]>([]);
  const [year, setYear] = useState(new Date().getFullYear());
  const [rows, setRows] = useState<Transaction[]>([]);
  const [staged, setStaged] = useState<Transaction[]>([]);
  const [parseErrors, setParseErrors] = useState<ParseError[]>([]);
  const [profiles, setProfiles] = useState<BankProfile[]>([]);
  const [rules, setRules] = useState<CategoryRule[]>([]);
  const [groups, setGroups] = useState<GroupMap>({});
  const [views, setViews] = useState<SavedView[]>([]);
  const [analysis, setAnalysis] = useState<AnalysisRow[]>([]);
  const [profileName, setProfileName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [attentionOnly, setAttentionOnly] = useState(false);
  const [groupBy, setGroupBy] = useState('category');
  const [chartType, setChartType] = useState<SavedView['chart']>('bar');
  const [groupText, setGroupText] = useState('{}');
  const [splitIndex, setSplitIndex] = useState<number | null>(null);
  const [splitAmount, setSplitAmount] = useState('0');
  const [splitCategory, setSplitCategory] = useState('');
  const [rulePattern, setRulePattern] = useState('');
  const [ruleType, setRuleType] = useState<CategoryRule['type']>('expense');
  const [ruleCategory, setRuleCategory] = useState('');
  const [ruleSave, setRuleSave] = useState(true);
  const [ruleSourceDescription, setRuleSourceDescription] = useState('');
  const [profileTest, setProfileTest] = useState<ParseResult | null>(null);
  const needsAttention = rows.filter(r => !r.category.trim()).length + staged.filter(r => r.type !== 'skip' && !r.category.trim()).length;

  const refresh = useCallback(async (selectedYear?: number) => {
    setBusy(true); setError('');
    try {
      const appInfo = await api.info();
      if (!appInfo.configured) { setInfo(appInfo); setYears([]); setRows([]); setViews([]); return; }
      const ys = await api.years();
      const chosenYear = selectedYear ?? new Date().getFullYear();
      setInfo(appInfo); setYears(ys); setYear(chosenYear);
      setRows(await api.loadYear(chosenYear));
      const [p, r, g, v] = await Promise.all([api.profiles(), api.rules(), api.groups(), api.views()]);
      setProfiles(p); setRules(r); setGroups(g); setGroupText(JSON.stringify(mapToGroupFirst(g), null, 2)); setViews(v);
      setProfileName(p[0]?.name ?? '');
      const a = await api.analyze(groupBy); setAnalysis(a);
    } catch (e) { setError(errorText(e)); }
    finally { setBusy(false); }
  }, [groupBy]);

  useEffect(() => { void refresh(); }, [refresh]);

  const runAnalysis = useCallback(async (dimension = groupBy) => {
    setBusy(true); setError('');
    try { setAnalysis(await api.analyze(dimension)); }
    catch (e) { setError(errorText(e)); }
    finally { setBusy(false); }
  }, [groupBy]);

  const persistRows = async (next: Transaction[]) => {
    setRows(next); setError('');
    try { await api.saveYear(year, next); setNotice('Saved'); }
    catch (e) { setError(errorText(e)); }
  };

  const updateRow = (index: number, patch: Partial<Transaction>, isStaged = false) => {
    const source = isStaged ? staged : rows;
    const next = source.map((row, i) => i === index ? { ...row, ...patch } : row);
    if (isStaged) setStaged(next); else setRows(next);
  };

  const importFile = async (file?: File) => {
    if (!file || !profileName) { setError('Choose a CSV file and a bank profile first.'); return; }
    setBusy(true); setError(''); setNotice('');
    try {
      const parsed = await api.importCsv(profileName, Array.from(new Uint8Array(await file.arrayBuffer())));
      setStaged(current => [...current, ...parsed.rows]); setParseErrors(parsed.errors);
      setNotice(`${parsed.rows.length} rows ready for review`);
    } catch (e) { setError(errorText(e)); }
    finally { setBusy(false); }
  };

  const commitStaged = async () => {
    setBusy(true); setError('');
    try {
      await api.commitRows(staged);
      setStaged([]); setParseErrors([]); setNotice('Import committed');
      await refresh(year);
    } catch (e) { setError(errorText(e)); }
    finally { setBusy(false); }
  };

  const removeRow = (index: number) => { void persistRows(rows.filter((_, i) => i !== index)); };
  const chartRows = useMemo(() => analysis, [analysis]);
  const chartOption = useMemo<EChartsOption>(() => chartType === 'pie' ? ({
    tooltip: { trigger: 'item' },
    legend: { bottom: 0 },
    series: [{ type: 'pie', radius: ['38%', '68%'], data: chartRows.map(r => ({ name: r.label, value: Number(r.amount) })) }],
  }) : ({
    tooltip: { trigger: 'axis' },
    grid: { left: 48, right: 20, top: 24, bottom: 52 },
    xAxis: { type: 'category', data: chartRows.map(r => r.label), axisLabel: { rotate: 20 } },
    yAxis: { type: 'value' },
    series: [chartType === 'line' ? { type: 'line', data: chartRows.map(r => Number(r.amount)), smooth: true, itemStyle: { color: '#497c62' } } : { type: 'bar', data: chartRows.map(r => Number(r.amount)), itemStyle: { color: '#497c62' } }],
  }), [chartRows, chartType]);

  const saveConfig = async <T,>(kind: string, value: T, saver: (v: T) => Promise<void>) => {
    setError(''); setNotice('');
    try { await saver(value); setNotice(`${kind} saved`); }
    catch (e) { setError(errorText(e)); }
  };

  const nav = <aside className="sidebar">
    <div className="brand"><div className="brand-mark">€</div><div><strong>spend-trend</strong><small>PERSONAL FINANCE</small></div></div>
    <div className="nav-label">WORKSPACE</div>
    <nav>{screens.map(item => <button key={item.name} className={`nav-item ${screen === item.name ? 'active' : ''}`} onClick={() => setScreen(item.name)}><span className="nav-icon">{item.icon}</span>{item.name}{item.name === 'Data' && needsAttention > 0 && <span className="nav-badge">{needsAttention}</span>}</button>)}</nav>
    <div className="sidebar-bottom"><span className="status-dot" /> Local files only</div>
  </aside>;

  let content;
  if (info && !info.configured) content = <><PageHeader title="Choose a data home" subtitle="The app uses the existing CSV and JSON files in a folder outside this repo." /><section className="panel settings-card"><div><h2>Configure local files</h2><p>Set SPEND_TREND_HOME or pass --data-dir when starting the app.</p></div><code>{info.pointerFile ?? 'Application Support/spend-trend/location'}</code><div className="settings-note">Create the folder with config/ and data/ directories, then write its absolute path to the pointer file above. You can also launch from a terminal with <code>--data-dir /path/to/data-home</code>.</div></section></>;
  else if (screen === 'Dashboard') content = <>
    <PageHeader title="Dashboard" subtitle="Your household spending, at a glance." />
    <div className="metric-row"><Metric label="CURRENT YEAR" value={String(year)} hint={`${rows.length.toLocaleString()} transactions`} /><Metric label="NEEDS ATTENTION" value={String(needsAttention)} hint="uncategorized rows" /><Metric label="DATA HOME" value={info?.configured ? 'Connected' : 'Not set'} hint={info?.dataHome ?? info?.pointerFile ?? ''} /></div>
    <section className="panel"><div className="panel-title"><div><h2>Spending by category</h2><p>All available years grouped by {groupBy}.</p></div><button className="button secondary" onClick={() => setScreen('Analyze')}>Open analysis ↗</button></div><ReactECharts option={chartOption} style={{ height: 330 }} /></section>
    <section className="panel"><h2>Saved views</h2>{views.length ? <div className="view-list">{views.map((view, i) => <button key={`${view.name}-${i}`} className="view-link" onClick={() => { setGroupBy(view.groupBy?.[0] ?? 'category'); setChartType(view.chart ?? 'bar'); setScreen('Analyze'); void runAnalysis(view.groupBy?.[0] ?? 'category'); }}><span className="view-dot">↗</span><span>{view.name}</span><small>{(view.groupBy ?? ['category']).join(' × ')}</small></button>)}</div> : <Empty>No saved views yet. Build one in Analyze.</Empty>}</section>
  </>;
  else if (screen === 'Analyze') content = <>
    <PageHeader title="Analyze" subtitle="Explore spending by category, group, merchant, month, year, or currency." />
    <section className="panel controls-panel"><label>Group by<select value={groupBy} onChange={e => { setGroupBy(e.target.value); void runAnalysis(e.target.value); }}><option>category</option><option>group</option><option>merchant</option><option>month</option><option>year</option><option>currency</option><option>type</option></select></label><label>Chart<select value={chartType} onChange={e => setChartType(e.target.value as SavedView['chart'])}><option value="bar">Bar</option><option value="line">Line</option><option value="pie">Pie</option><option value="table">Table</option></select></label><label>Year<select value={year} onChange={() => undefined}><option value={year}>All years</option></select></label><button className="button primary" onClick={() => { const name = window.prompt('Name this view'); if (name?.trim()) void saveConfig('View', [...views, { name: name.trim(), width: 'half', chart: chartType ?? 'bar', groupBy: [groupBy], measure: 'sum', filters: {} }], api.saveViews).then(() => setViews([...views, { name: name.trim(), width: 'half', chart: chartType ?? 'bar', groupBy: [groupBy], measure: 'sum', filters: {} }])); }}>Save as view</button></section>
    {chartType === 'table' ? <DataTable rows={analysis.map(r => ({ label: r.label, amount: r.amount, currency: r.currency, year: r.year }))} /> : <section className="panel"><ReactECharts option={chartOption} style={{ height: 420 }} /></section>}
  </>;
  else if (screen === 'Data') content = <>
    <PageHeader title="Data" subtitle="Import, review, and edit your transaction records." actions={<><select className="year-select" value={year} onChange={e => { const y = Number(e.target.value); setYear(y); void api.loadYear(y).then(setRows).catch(e => setError(errorText(e))); }}><option value={year}>{year}</option>{years.filter(y => y.year !== year).map(y => <option key={y.year}>{y.year}</option>)}</select><button className="button secondary" onClick={() => setAttentionOnly(!attentionOnly)}>{attentionOnly ? 'Show all rows' : 'Needs attention'}</button><button className="button primary" onClick={() => void persistRows([...rows, emptyTransaction()])}>＋ Add row</button></>} />
    <section className="panel import-panel"><div className="import-label"><span className="import-icon">↑</span><div><strong>Import bank CSV</strong><small>Choose the matching bank profile, then review the parsed rows before committing.</small></div></div><select value={profileName} onChange={e => setProfileName(e.target.value)}><option value="">Select profile</option>{profiles.map(p => <option key={p.name}>{p.name}</option>)}</select><label className="button secondary file-button">Choose CSV<input type="file" accept=".csv,text/csv" onChange={e => void importFile(e.target.files?.[0])} /></label>{staged.length > 0 && <button className="button primary" onClick={() => void commitStaged()}>Commit {staged.length} rows</button>}</section>
    {parseErrors.length > 0 && <div className="warning"><strong>{parseErrors.length} rows could not be parsed.</strong>{parseErrors.slice(0, 4).map((e, i) => <div key={i}>Line {e.lineNumber}: {e.message}</div>)}</div>}
    {staged.length > 0 && <section className="panel"><div className="panel-title"><div><h2>Staged rows</h2><p>Review and edit before committing. Blank categories are allowed; Skip rows are discarded.</p></div><button className="button subtle" onClick={() => { setStaged([]); setParseErrors([]); }}>Discard import</button></div><TransactionTable rows={staged} allowSkip onChange={(i, p) => updateRow(i, p, true)} onDelete={i => setStaged(staged.filter((_, n) => i !== n))} /></section>}
    <section className="panel"><div className="panel-title"><div><h2>{year} transactions</h2><p>{rows.length.toLocaleString()} rows · changes save to the CSV file</p></div></div><TransactionTable rows={attentionOnly ? rows.filter(r => !r.category.trim()) : rows} onChange={(i, p) => { const real = attentionOnly ? rows.findIndex(r => r === rows.filter(x => !x.category.trim())[i]) : i; updateRow(real, p); }} onCommit={() => void persistRows(rows)} onDelete={i => { const real = attentionOnly ? rows.findIndex(r => r === rows.filter(x => !x.category.trim())[i]) : i; removeRow(real); }} onSplit={i => { const real = attentionOnly ? rows.findIndex(r => r === rows.filter(x => !x.category.trim())[i]) : i; setSplitIndex(real); setSplitAmount('0'); setSplitCategory(''); }} onMakeRule={i => { const real = attentionOnly ? rows.findIndex(r => r === rows.filter(x => !x.category.trim())[i]) : i; const source = rows[real]; setRuleSourceDescription(source.rawDescription); setRulePattern(source.rawDescription.trim().toLowerCase().replace(/\s+/g, ' ')); setRuleType(source.type === 'skip' ? 'expense' : source.type); setRuleCategory(source.category); setRuleSave(true); }} /></section>
  </>;
  else if (screen === 'Profiles') content = <><PageHeader title="Bank profiles" subtitle="Profiles describe how to read each bank's CSV export." actions={<button className="button primary" onClick={() => setProfiles([...profiles, { name: 'New profile', defaultCurrency: 'EUR', delimiter: ',', dateColumn: 'Date', dateFormat: '%Y-%m-%d', amountColumn: 'Amount', decimalSeparator: '.', descriptionColumns: ['Description'] }])}>＋ Add profile</button>} /><JsonEditor key={JSON.stringify(profiles)} value={profiles} onSave={value => { setProfiles(value); void saveConfig('Profiles', value, api.saveProfiles); }} /><section className="panel import-panel"><div className="import-label"><span className="import-icon">✓</span><div><strong>Test parse</strong><small>Save profile changes first, then choose a sample CSV to preview normalized rows.</small></div></div><select value={profileName} onChange={e => setProfileName(e.target.value)}><option value="">Select profile</option>{profiles.map(p => <option key={p.name}>{p.name}</option>)}</select><label className="button secondary file-button">Choose sample<input type="file" accept=".csv,text/csv" onChange={async e => { const file = e.target.files?.[0]; if (!file || !profileName) return; try { setProfileTest(await api.importCsv(profileName, Array.from(new Uint8Array(await file.arrayBuffer())))); } catch (error) { setError(errorText(error)); } }} /></label></section>{profileTest && <section className="panel"><h2>Parse preview</h2><p>{profileTest.rows.length} normalized rows · {profileTest.errors.length} parse errors</p><DataTable rows={profileTest.rows.slice(0, 10).map(row => ({ date: row.date, amount: row.amount, currency: row.currency, type: row.type, rawDescription: row.rawDescription, category: row.category }))} />{profileTest.errors.map((issue, i) => <div className="warning" key={i}>Line {issue.lineNumber}: {issue.message}</div>)}</section>}</>;
  else if (screen === 'Rules') content = <><PageHeader title="Categorization rules" subtitle="Longest matching description substring wins." actions={<button className="button primary" onClick={() => setRules([...rules, { pattern: '', type: 'expense', category: '' }])}>＋ Add rule</button>} /><JsonEditor key={JSON.stringify(rules)} value={rules} onSave={value => { setRules(value); void saveConfig('Rules', value, api.saveRules); }} /></>;
  else if (screen === 'Groups') content = <><PageHeader title="Category groups" subtitle="Map expense categories into analysis groups. Unmapped categories appear as Rest." /><section className="panel"><label className="editor-label">Group-first JSON<textarea className="json-editor" value={groupText} onChange={e => setGroupText(e.target.value)} spellCheck={false} /></label><div className="form-footer"><span>Stored as config/category-groups.json</span><button className="button primary" onClick={() => { try { const parsed = groupFirstToMap(JSON.parse(groupText) as Record<string, string[]>); setGroups(parsed); void saveConfig('Groups', parsed, api.saveGroups); } catch (e) { setError(`Invalid JSON: ${errorText(e)}`); } }}>Save groups</button></div></section><section className="panel"><h2>Current groups</h2><div className="group-chips">{Object.entries(mapToGroupFirst(groups)).map(([group, categories]) => <div className="group-card" key={group}><strong>{group}</strong><p>{categories.join(', ') || 'No categories'}</p><small>{categories.length} categories</small></div>)}</div></section></>;
  else if (screen === 'Historical') content = <><PageHeader title="Historical data" subtitle="Annual summary files are read-only here and remain editable as CSV files." />{years.filter(y => y.state === 'summarized').map(y => <YearSummary key={y.year} year={y.year} />)}</>;
  else content = <><PageHeader title="Settings" subtitle="Local storage and year lifecycle." /><section className="panel settings-card"><div><h2>Data folder</h2><p>All configuration and spending files stay on this machine.</p></div><code>{info?.dataHome ?? 'No data home configured'}</code><div className="settings-note">To choose a folder, set <code>SPEND_TREND_HOME</code> or launch with <code>--data-dir &lt;path&gt;</code>.</div></section><section className="panel settings-card"><div><h2>Year lifecycle</h2><p>Closing summarizes a year and freezes its current category group mapping.</p></div><div className="inline-actions"><select value={year} onChange={e => setYear(Number(e.target.value))}>{years.map(y => <option key={y.year}>{y.year}</option>)}</select><button className="button secondary" onClick={() => void api.closeYear(year).then(() => { setNotice(`${year} closed`); void refresh(year); }).catch(e => setError(errorText(e)))}>Close year</button><button className="button secondary" onClick={() => void api.reopenYear(year).then(() => { setNotice(`${year} reopened`); void refresh(year); }).catch(e => setError(errorText(e)))}>Reopen year</button></div></section></>;

  const applyRule = async () => {
    const pattern = rulePattern.trim().toLowerCase().replace(/\s+/g, ' ');
    if (!pattern) { setError('Rule pattern cannot be empty.'); return; }
    const nextRules = ruleSave ? [...rules, { pattern, type: ruleType, category: ruleType === 'skip' ? null : ruleCategory }] : rules;
    const nextStaged = staged.map(row => {
      const description = row.rawDescription.trim().toLowerCase().replace(/\s+/g, ' ');
      if (!description.includes(pattern)) return row;
      return { ...row, type: ruleType, category: ruleType === 'skip' ? '' : ruleCategory };
    });
    try { if (ruleSave) await api.saveRules(nextRules); setRules(nextRules); setStaged(nextStaged); setNotice(ruleSave ? 'Rule saved and applied to staged rows' : 'Applied to staged rows'); setRuleSourceDescription(''); }
    catch (e) { setError(errorText(e)); }
  };
  const saveSplit = async () => {
    if (splitIndex === null) return;
    const original = rows[splitIndex];
    const portion = Number(splitAmount);
    if (!Number.isFinite(portion) || portion === 0) { setError('Enter a nonzero split amount.'); return; }
    const split: Transaction = { date: original.date, amount: String(portion), currency: original.currency, type: original.type, rawDescription: '', category: splitCategory, notes: '' };
    const updated = rows.map((row, i) => i === splitIndex ? { ...row, amount: String(Number(row.amount) - portion) } : row);
    await persistRows([...updated, split]);
    setSplitIndex(null);
  };

  return <div className="app-shell">{nav}<main className="main"><header className="topbar"><div className="breadcrumb">spend-trend <span>/</span> <strong>{screen}</strong></div><div className="topbar-right"><span className="local-indicator"><i /> LOCAL</span><span className="avatar">ST</span></div></header><div className="content">{busy && <div className="busy-line" />} {error && <div className="toast error-toast" role="alert">{error}<button onClick={() => setError('')}>×</button></div>}{notice && <div className="toast success-toast">{notice}<button onClick={() => setNotice('')}>×</button></div>}{content}</div></main>
    {splitIndex !== null && <div className="modal-backdrop" role="presentation"><section className="panel modal-panel" role="dialog" aria-modal="true" aria-labelledby="split-title"><h2 id="split-title">Split transaction</h2><p>Reduce the original amount and add a separate row on the same date and currency.</p><label>Split amount<input value={splitAmount} onChange={e => setSplitAmount(e.target.value)} /></label><label>Split category<input value={splitCategory} onChange={e => setSplitCategory(e.target.value)} /></label><div className="form-footer"><button className="button secondary" onClick={() => setSplitIndex(null)}>Cancel</button><button className="button primary" onClick={() => void saveSplit()}>Save split</button></div></section></div>}
    {ruleSourceDescription && <div className="modal-backdrop" role="presentation"><section className="panel modal-panel" role="dialog" aria-modal="true" aria-labelledby="rule-title"><h2 id="rule-title">Make a rule from this row</h2><p>Matches {staged.filter(row => row.rawDescription.toLowerCase().includes(rulePattern.toLowerCase())).length} staged rows and {rows.filter(row => row.rawDescription.toLowerCase().includes(rulePattern.toLowerCase())).length} committed rows in {year}.</p><label>Pattern<input value={rulePattern} onChange={e => setRulePattern(e.target.value)} /></label><label>Type<select value={ruleType} onChange={e => setRuleType(e.target.value as CategoryRule['type'])}><option value="expense">Expense</option><option value="income">Income</option><option value="skip">Skip</option></select></label>{ruleType !== 'skip' && <label>Category<input value={ruleCategory} onChange={e => setRuleCategory(e.target.value)} /></label>}<label className="checkbox-row"><input type="checkbox" checked={ruleSave} onChange={e => setRuleSave(e.target.checked)} /> Save rule for future imports</label><div className="form-footer"><button className="button secondary" onClick={() => setRuleSourceDescription('')}>Cancel</button><button className="button primary" onClick={() => void applyRule()}>Apply rule</button></div></section></div>}
  </div>;
}

function PageHeader({ title, subtitle, actions }: { title: string; subtitle: string; actions?: ReactNode }) { return <div className="page-header"><div><div className="eyebrow">HOUSEHOLD FINANCE</div><h1>{title}</h1><p>{subtitle}</p></div>{actions && <div className="header-actions">{actions}</div>}</div>; }
function Metric({ label, value, hint }: { label: string; value: string; hint: string }) { return <div className="metric panel"><span>{label}</span><strong>{value}</strong><small>{hint}</small></div>; }
function Empty({ children }: { children: ReactNode }) { return <div className="empty">{children}</div>; }

function TransactionTable({ rows, onChange, onCommit, onDelete, onSplit, onMakeRule, allowSkip = false }: { rows: Transaction[]; onChange: (index: number, patch: Partial<Transaction>) => void; onCommit?: () => void; onDelete: (index: number) => void; onSplit?: (index: number) => void; onMakeRule?: (index: number) => void; allowSkip?: boolean }) {
  const columns = useMemo<ColumnDef<Transaction>[]>(() => [
    { accessorKey: 'date', header: 'Date', size: 120 },
    { accessorKey: 'rawDescription', header: 'Description', size: 210 },
    { accessorKey: 'amount', header: 'Amount', size: 120 },
    { accessorKey: 'currency', header: 'Currency', size: 80 },
    { accessorKey: 'type', header: 'Type', size: 100 },
    { accessorKey: 'category', header: 'Category', size: 150 },
    { accessorKey: 'notes', header: 'Notes', size: 140 },
  ], []);
  const table = useReactTable({ data: rows, columns, getCoreRowModel: getCoreRowModel() });
  if (!rows.length) return <Empty>No transactions to show.</Empty>;
  return <div className="table-scroll"><table className="data-table"><thead>{table.getHeaderGroups().map(group => <tr key={group.id}>{group.headers.map(header => <th key={header.id}>{flexRender(header.column.columnDef.header, header.getContext())}</th>)}<th aria-label="Actions" /></tr>)}</thead><tbody>{table.getRowModel().rows.map(row => <tr key={row.id}>{row.getVisibleCells().map(cell => {
    const index = row.index;
    const key = cell.column.id as keyof Transaction;
    const value = String(cell.getValue() ?? '');
    return <td key={cell.id}>{key === 'type' ? <select value={value} onChange={e => onChange(index, { type: e.target.value as Transaction['type'] })} onBlur={onCommit}><option value="expense">Expense</option><option value="income">Income</option>{allowSkip && <option value="skip">Skip</option>}</select> : <input aria-label={String(cell.column.columnDef.header)} type={key === 'date' ? 'date' : 'text'} value={value} onChange={e => onChange(index, { [key]: e.target.value })} onBlur={onCommit} className={key === 'amount' ? 'amount-input' : ''} />}</td>;
  })}<td className="row-actions">{onSplit && <button className="icon-button" aria-label="Split row" title="Split row" onClick={() => onSplit(row.index)}>÷</button>}{onMakeRule && <button className="icon-button" aria-label="Make rule from row" title="Make rule" onClick={() => onMakeRule(row.index)}>⌘</button>}<button className="icon-button danger" aria-label="Delete row" onClick={() => onDelete(row.index)}>×</button></td></tr>)}</tbody></table></div>;
}

function DataTable({ rows }: { rows: Array<Record<string, string | number | null>> }) { return <section className="panel"><div className="table-scroll"><table className="data-table"><thead><tr>{Object.keys(rows[0] ?? { label: '', amount: '' }).map(k => <th key={k}>{k}</th>)}</tr></thead><tbody>{rows.map((row, i) => <tr key={i}>{Object.keys(row).map(k => <td key={k}>{String(row[k] ?? '')}</td>)}</tr>)}</tbody></table></div>{!rows.length && <Empty>No analysis rows found.</Empty>}</section>; }

function JsonEditor<T>({ value, onSave }: { value: T; onSave: (value: T) => void }) {
  const [text, setText] = useState(JSON.stringify(value, null, 2));
  const [localError, setLocalError] = useState('');
  return <section className="panel"><label className="editor-label">Editable JSON<textarea className="json-editor" value={text} onChange={e => { setText(e.target.value); try { JSON.parse(e.target.value); setLocalError(''); } catch { setLocalError('JSON is incomplete or invalid; fix it before saving.'); } }} spellCheck={false} /></label><div className="form-footer">{localError ? <span className="field-error">{localError}</span> : <span>Comment keys beginning with _ are ignored.</span>}<button disabled={!!localError} className="button primary" onClick={() => { try { onSave(JSON.parse(text) as T); } catch { setLocalError('JSON is incomplete or invalid; fix it before saving.'); } }}>Save changes</button></div></section>;
}

function mapToGroupFirst(mapping: GroupMap): Record<string, string[]> {
  const result: Record<string, string[]> = {};
  for (const [category, group] of Object.entries(mapping)) result[group] = [...(result[group] ?? []), category];
  for (const categories of Object.values(result)) categories.sort();
  return result;
}
function groupFirstToMap(groups: Record<string, string[]>): GroupMap {
  const result: Record<string, string> = {};
  for (const [group, categories] of Object.entries(groups)) for (const category of categories) result[category] = group;
  return result;
}

function YearSummary({ year }: { year: number }) {
  const [summary, setSummary] = useState<HistoricalSummary[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [failed, setFailed] = useState(false);
  useEffect(() => { void Promise.all([api.summary(year), api.summaryWarnings(year)]).then(([rows, issues]) => { setSummary(rows); setWarnings(issues); }).catch(() => setFailed(true)); }, [year]);
  if (failed) return <section className="panel"><h2>{year}</h2><p className="muted">Could not load this year.</p></section>;
  return <section className="panel"><div className="panel-title"><div><h2>{year}</h2><p>Summary data is stored in data/{year}/summary.csv.</p></div></div>{warnings.length > 0 && <div className="warning"><strong>{warnings.length} malformed summary rows skipped.</strong>{warnings.map((warning, i) => <div key={i}>{warning}</div>)}</div>}{summary.length ? <DataTable rows={summary.map(r => ({ type: r.type, category: r.category, currency: r.currency, amount: r.amount }))} /> : <p className="muted">Use the CSV file for annual summary rows. Transaction years are available in Data.</p>}</section>;
}
