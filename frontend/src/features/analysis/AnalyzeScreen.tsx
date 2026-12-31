import { useRef, useState } from 'react';
import type { Workspace } from '../../app/useWorkspace';
import { DataTable } from '../../components/common';
import { AnalysisChart } from '../../components/AnalysisChart';
import type { AnalysisFilterField, AnalysisFilters, SavedView } from '../../types';
import { sortAlphabetically } from '../../utils/sortAlphabetically';

const filterFields: { field: AnalysisFilterField; label: string }[] = [
  { field: 'year', label: 'Year' },
  { field: 'type', label: 'Type' },
  { field: 'category', label: 'Category' },
  { field: 'group', label: 'Group' },
  { field: 'merchant', label: 'Merchant' },
  { field: 'currency', label: 'Currency' },
];

type PendingFilter = { id: number; field: AnalysisFilterField | '' };

function FilterValueDropdown({ options, selected, onChange }: {
  options: string[];
  selected: string[];
  onChange: (values: string[]) => void;
}) {
  return <details className="filter-value-dropdown">
    <summary>{selected.length ? `${selected.length} selected` : 'All values'}</summary>
    <div className="filter-value-menu">
      <div className="filter-value-actions">
        <button type="button" onClick={() => onChange(options)}>Select all</button>
        <button type="button" onClick={() => onChange([])}>Clear filter</button>
      </div>
      <small className="filter-value-hint">Choose one or more values. With none selected, all values are included.</small>
      <div className="filter-value-options">{options.map(value => <label key={value}>
        <input type="checkbox" checked={selected.includes(value)} onChange={event => {
          onChange(event.target.checked ? [...selected, value] : selected.filter(item => item !== value));
        }} />
        <span>{value}</span>
      </label>)}</div>
      {!options.length && <small>No values available</small>}
    </div>
  </details>;
}

export function AnalyzeScreen({ workspace }: {
  workspace: Pick<Workspace, 'analysis' | 'analysisFilters' | 'analysisFilterOptions' | 'chartType' | 'dashboardView' | 'editingDashboardView' | 'editingViewIndex' | 'groupBy' | 'views' | 'setAnalysisFilters' | 'setGroupBy' | 'setChartType' | 'runAnalysis' | 'saveView' | 'saveDashboardView'>;
}) {
  const [pendingFilters, setPendingFilters] = useState<PendingFilter[]>([]);
  const [saveDialogOpen, setSaveDialogOpen] = useState(false);
  const [viewName, setViewName] = useState('');
  const nextFilterId = useRef(0);
  const editingSavedView = workspace.editingViewIndex === null ? undefined : workspace.views[workspace.editingViewIndex];
  const editingView = editingSavedView ?? (workspace.editingDashboardView ? workspace.dashboardView : undefined);

  const updateFilters = (filters: AnalysisFilters) => {
    workspace.setAnalysisFilters(filters);
    void workspace.runAnalysis(workspace.groupBy, filters);
  };
  const saveView = async (asNew = false) => {
    const name = viewName.trim();
    if (!name) return;
    const view: SavedView = {
      name, width: 'half', chart: workspace.chartType,
      groupBy: [workspace.groupBy], measure: 'sum', filters: workspace.analysisFilters,
    };
    const saved = workspace.editingDashboardView && !asNew
      ? await workspace.saveDashboardView(view)
      : await workspace.saveView(view, asNew ? null : workspace.editingViewIndex);
    if (saved) setSaveDialogOpen(false);
  };
  const openSaveDialog = () => {
    setViewName(editingView?.name ?? '');
    setSaveDialogOpen(true);
  };
  const activeFilters = Object.entries(workspace.analysisFilters)
    .filter((entry): entry is [AnalysisFilterField, string[]] => Array.isArray(entry[1]) && entry[1].length > 0);
  const usedFields = new Set<AnalysisFilterField>([
    ...activeFilters.map(([field]) => field),
    ...pendingFilters.flatMap(({ field }) => field ? [field] : []),
  ]);
  const changeActiveField = (oldField: AnalysisFilterField, newField: AnalysisFilterField) => {
    const next = { ...workspace.analysisFilters };
    delete next[oldField];
    updateFilters(next);
    setPendingFilters(current => [...current, { id: nextFilterId.current++, field: newField }]);
  };
  const chooseValues = (field: AnalysisFilterField, values: string[], pendingId?: number) => {
    const next = { ...workspace.analysisFilters };
    if (values.length) next[field] = values;
    else delete next[field];
    updateFilters(next);
    if (pendingId !== undefined && values.length) {
      setPendingFilters(current => current.filter(item => item.id !== pendingId));
    }
  };

  return <>
    <div className="analysis-page-actions">
      <span>{editingSavedView ? <>Editing saved view: <strong>{editingSavedView.name}</strong></> : workspace.editingDashboardView ? <>Editing dashboard visualization: <strong>{workspace.dashboardView.name}</strong></> : 'New view — save it to add it to your dashboard.'}</span>
      <button className="button primary" onClick={openSaveDialog}>{editingView ? 'Save changes' : 'Save as new view'}</button>
    </div>

    <section className="panel filter-editor-panel">
      <div className="filter-editor">
        <div className="builder-section-heading">
          <span className="builder-step">1</span>
          <div><h2>Filters <span>(optional)</span></h2><p>Choose values to narrow the data. Filters combine with AND.</p></div>
          <button className="button secondary" disabled={usedFields.size === filterFields.length || pendingFilters.some(item => !item.field)} onClick={() => setPendingFilters(current => [...current, { id: nextFilterId.current++, field: '' }])}>＋ Add filter</button>
        </div>
        {activeFilters.map(([field, values]) => <div className="analysis-filter-row" key={`filter-${field}`}>
          <label>Property<select value={field} onChange={event => {
            const newField = event.target.value as AnalysisFilterField;
            if (newField !== field) changeActiveField(field, newField);
          }}>{filterFields.map(item => <option key={item.field} value={item.field} disabled={item.field !== field && usedFields.has(item.field)}>{item.label}</option>)}</select></label>
          <label>Equals / any of<FilterValueDropdown options={sortAlphabetically(workspace.analysisFilterOptions[field] ?? [])} selected={values} onChange={next => chooseValues(field, next)} /></label>
          <button className="filter-remove" aria-label={`Remove ${field} filter`} onClick={() => updateFilters(Object.fromEntries(Object.entries(workspace.analysisFilters).filter(([key]) => key !== field)) as AnalysisFilters)}>×</button>
        </div>)}
        {pendingFilters.map(pending => <div className="analysis-filter-row" key={pending.field ? `filter-${pending.field}` : `pending-${pending.id}`}>
          <label>Property<select value={pending.field} onChange={event => setPendingFilters(current => current.map(item => item.id === pending.id ? { ...item, field: event.target.value as AnalysisFilterField | '' } : item))}>
            <option value="">Choose property</option>
            {filterFields.map(item => <option key={item.field} value={item.field} disabled={item.field !== pending.field && usedFields.has(item.field)}>{item.label}</option>)}
          </select></label>
           <label>Equals / any of<FilterValueDropdown options={sortAlphabetically(pending.field ? workspace.analysisFilterOptions[pending.field] ?? [] : [])} selected={[]} onChange={values => pending.field && chooseValues(pending.field, values, pending.id)} /></label>
          <button className="filter-remove" aria-label="Remove filter row" onClick={() => setPendingFilters(current => current.filter(item => item.id !== pending.id))}>×</button>
        </div>)}
        {!activeFilters.length && !pendingFilters.length && <small className="filter-empty">No filters — all available data is included.</small>}
      </div>
    </section>

    <section className="panel visualization-panel">
      <div className="builder-section-heading">
        <span className="builder-step">2</span>
        <div><h2>Visualization</h2><p>Choose how to group and display the data.</p></div>
      </div>
      <div className="visualization-fields">
        <label>Group by<select value={workspace.groupBy} onChange={event => {
          workspace.setGroupBy(event.target.value);
          void workspace.runAnalysis(event.target.value);
        }}><option>category</option><option>group</option><option>merchant</option><option>month</option><option>year</option><option>currency</option><option>type</option></select></label>
        <label>Chart type<select value={workspace.chartType} onChange={event => workspace.setChartType(event.target.value as NonNullable<SavedView['chart']>)}><option value="bar">Bar</option><option value="line">Line</option><option value="pie">Pie</option><option value="table">Table</option></select></label>
      </div>
    </section>

    {workspace.chartType === 'table'
      ? <DataTable rows={workspace.analysis.map(row => ({ label: row.label, type: row.type, amount: row.amount, currency: row.currency, year: row.year }))} />
      : <AnalysisChart rows={workspace.analysis} chartType={workspace.chartType} groupBy={workspace.groupBy} onUseBar={() => workspace.setChartType('bar')} />}

    {saveDialogOpen && <div className="modal-backdrop" role="presentation"><section className="panel modal-panel" role="dialog" aria-modal="true" aria-labelledby="save-view-title">
      <h2 id="save-view-title">{editingSavedView ? 'Save changes to view' : workspace.editingDashboardView ? 'Save dashboard visualization' : 'Save as new view'}</h2>
      <p>{editingSavedView ? 'Update this saved view or save your changes as a separate view.' : workspace.editingDashboardView ? 'Update the built-in dashboard chart or add this setup as a separate saved view.' : 'Choose a name for this dashboard view.'}</p>
      <label>View name<input autoFocus value={viewName} onChange={event => setViewName(event.target.value)} placeholder="e.g. Monthly groceries" onKeyDown={event => { if (event.key === 'Enter' && viewName.trim()) void saveView(); }} /></label>
      <div className="form-footer"><button className="button secondary" onClick={() => setSaveDialogOpen(false)}>Cancel</button><div className="inline-actions">
        {editingView && <button className="button secondary" disabled={!viewName.trim()} onClick={() => void saveView(true)}>Save as new</button>}
        <button className="button primary" disabled={!viewName.trim()} onClick={() => void saveView()}>{editingView ? 'Save changes' : 'Save view'}</button>
      </div></div>
    </section></div>}
  </>;
}
