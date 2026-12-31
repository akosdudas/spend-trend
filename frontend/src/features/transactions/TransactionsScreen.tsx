import { useEffect, useState } from 'react';
import type { CategoryRule, Transaction } from '../../types';
import type { Workspace } from '../../app/useWorkspace';
import { CategoriesPanel } from './CategoriesPanel';
import { ImportDialog } from './ImportDialog';
import { LegacySummary } from './LegacySummary';
import { ManualEntryDialog } from './ManualEntryDialog';
import { RuleDialog } from './RuleDialog';
import { SplitDialog } from './SplitDialog';
import { BulkEditDialog } from './BulkEditDialog';
import { TransactionTable } from './TransactionTable';
import { LongDateInput } from '../../components/LongDateInput';
import { YearStrip } from './YearStrip';
import type { BulkEditOperation } from '../../types';
import { applyBulkEditInView, stagedBulkEditAvailability, yearBulkEditAvailability } from './bulkEditModel';
import { sortAlphabetically } from '../../utils/sortAlphabetically';
import { useStickyTransactionFilters } from './useStickyTransactionFilters';

type SubTab = 'transactions' | 'categories';
type TransactionsView = 'year' | 'staged';

export function TransactionsScreen({ workspace }: {
  workspace: Pick<Workspace,
    'rows' | 'staged' | 'parseErrors' | 'profiles' | 'year' | 'years' | 'locked' | 'legacy' | 'busy' |
     'groups' | 'rules' | 'assignGroup' | 'removeCategory' | 'copyPreviousCategories' | 'renameCategory' | 'setError' |
    'setStaged' | 'setParseErrors' | 'suggestRulePattern' | 'chooseImportFiles' | 'previewImportPath' | 'suggestImportProfile' |
     'selectYear' | 'persistRows' | 'updateRow' | 'updateStagedRow' | 'stageImports' | 'addNextYear' |
     'commitStaged' | 'countRuleMatches' | 'applyRule' | 'splitRow' | 'previewSplitAmount' | 'lockYear' | 'unlockYear'
     | 'previewBulkConversion' | 'applyBulkEdit'
  >;
}) {
  const [subTab, setSubTab] = useState<SubTab>('transactions');
  const [view, setView] = useState<TransactionsView>('year');
  const [yearFilterEpoch, setYearFilterEpoch] = useState(0);
  const [stagedFilterEpoch, setStagedFilterEpoch] = useState(0);
  const [importing, setImporting] = useState(false);
  const [attentionOnly, setAttentionOnly] = useState(false);
  const [transactionSearch, setTransactionSearch] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | Transaction['type']>('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [stagedAttentionOnly, setStagedAttentionOnly] = useState(false);
  const [stagedSearch, setStagedSearch] = useState('');
  const [stagedFromDate, setStagedFromDate] = useState('');
  const [stagedToDate, setStagedToDate] = useState('');
  const [stagedTypeFilter, setStagedTypeFilter] = useState<'all' | Transaction['type']>('all');
  const [stagedCategoryFilter, setStagedCategoryFilter] = useState('all');
  const [splitIndex, setSplitIndex] = useState<number | null>(null);
  const [addingTransaction, setAddingTransaction] = useState(false);
  const [bulkEditing, setBulkEditing] = useState(false);
  const [ruleDialog, setRuleDialog] = useState<{
    description: string;
    pattern: string;
    type: CategoryRule['type'];
    category: string;
  } | null>(null);
  const { rows, staged, year } = workspace;
  useEffect(() => {
    setFromDate('');
    setToDate('');
  }, [year]);
  const categoryNames = sortAlphabetically([...new Set([...Object.keys(workspace.groups.mapped), ...workspace.groups.used])]);
  const stagedCategoryNames = sortAlphabetically([...new Set([...categoryNames, ...staged.map(row => row.category).filter(Boolean)])]);
  const ruleCategories: Record<'income' | 'expense', string[]> = {
    income: [...new Set([
      ...rows.filter(row => row.type === 'income').map(row => row.category),
      ...staged.filter(row => row.type === 'income').map(row => row.category),
      ...workspace.rules.filter(rule => rule.type === 'income').map(rule => rule.category ?? ''),
    ].filter(Boolean))],
    expense: [...new Set([
      ...categoryNames,
      ...rows.filter(row => row.type === 'expense').map(row => row.category),
      ...staged.filter(row => row.type === 'expense').map(row => row.category),
      ...workspace.rules.filter(rule => rule.type === 'expense').map(rule => rule.category ?? ''),
    ].filter(Boolean))],
  };
  ruleCategories.income = sortAlphabetically(ruleCategories.income);
  ruleCategories.expense = sortAlphabetically(ruleCategories.expense);

  const makeRule = async (source: Transaction) => {
    try {
      const pattern = await workspace.suggestRulePattern(source.rawDescription);
      setRuleDialog({
        description: source.rawDescription,
        pattern,
        type: source.type,
        category: source.category,
      });
    } catch (cause) {
      workspace.setError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const normalizedSearch = transactionSearch.trim().toLocaleLowerCase();
  const transactionFilters = {
    search: normalizedSearch,
    fromDate,
    toDate,
    type: typeFilter,
    category: categoryFilter,
    uncategorizedOnly: attentionOnly,
  };
  const transactionReview = useStickyTransactionFilters(rows, transactionFilters, `${year}:${yearFilterEpoch}`);
  const visibleIndexes = transactionReview.indexes;
  const visibleRows = visibleIndexes.map(index => rows[index]);
  const originalIndex = (visibleIndex: number) => visibleIndexes[visibleIndex];
  const hasActiveFilters = !!normalizedSearch || !!fromDate || !!toDate || typeFilter !== 'all' || categoryFilter !== 'all' || attentionOnly;
  const normalizedStagedSearch = stagedSearch.trim().toLocaleLowerCase();
  const stagedFilters = {
    search: normalizedStagedSearch,
    fromDate: stagedFromDate,
    toDate: stagedToDate,
    type: stagedTypeFilter,
    category: stagedCategoryFilter,
    uncategorizedOnly: stagedAttentionOnly,
  };
  const stagedReview = useStickyTransactionFilters(staged, stagedFilters, `staged:${stagedFilterEpoch}`);
  const stagedIndexes = stagedReview.indexes;
  const hasActiveStagedFilters = !!normalizedStagedSearch || !!stagedFromDate || !!stagedToDate || stagedTypeFilter !== 'all' || stagedCategoryFilter !== 'all' || stagedAttentionOnly;
  const stagedTransactions = staged.filter(row => row.type !== 'skip').length;
  const hasYears = workspace.years.length > 0;
  const hasStagedContent = staged.length > 0 || workspace.parseErrors.length > 0;
  const showingStaged = view === 'staged' && hasStagedContent;
  const targetYears = [...new Set(staged
    .filter(row => row.type !== 'skip')
    .map(row => Number(row.date.slice(0, 4)))
    .filter(target => Number.isInteger(target) && target > 0))].sort((left, right) => left - right);
  const multipleTargetYears = targetYears.length > 1;
  const lockedTargets = targetYears.filter(target => workspace.years.some(item => item.year === target && item.locked));
  const legacyTargets = targetYears.filter(target => workspace.years.some(item => item.year === target && item.state === 'legacy'));
  const blockedTargets = new Set([...lockedTargets, ...legacyTargets]);
  const previousYear = workspace.years
    .map(item => item.year)
    .filter(item => item < year)
    .reduce<number | null>((latest, item) => (latest === null || item > latest ? item : latest), null);
  const stagedBulkButton = stagedBulkEditAvailability(staged.length, workspace.busy);
  const yearBulkButton = yearBulkEditAvailability(workspace.legacy, workspace.locked, rows.length, workspace.busy);
  const openBulkEdit = () => setBulkEditing(true);
  const applyBulkEdit = async (indexes: number[], operation: BulkEditOperation): Promise<boolean> => {
    const saved = await applyBulkEditInView(
      showingStaged ? staged : rows,
      indexes,
      operation,
      showingStaged,
      workspace.applyBulkEdit,
      workspace.persistRows,
      workspace.setStaged,
      workspace.setError,
    );
    if (saved && operation.type === 'delete') {
      (showingStaged ? stagedReview : transactionReview).removeIndexes(indexes);
    }
    return saved;
  };

  return <>
    <YearStrip
      years={workspace.years}
      selected={year}
      showStaged={hasStagedContent}
      stagedCount={staged.length}
      stagedSelected={showingStaged}
      onSelect={selected => {
        if (view === 'staged') setSubTab('transactions');
        setView('year');
        void workspace.selectYear(selected).then(() => setYearFilterEpoch(epoch => epoch + 1));
      }}
      onSelectStaged={() => setView('staged')}
      onImport={() => setImporting(true)}
      onAddNextYear={() => void workspace.addNextYear()}
      busy={workspace.busy}
    />
    {showingStaged
      ? <>
        {multipleTargetYears && <div className="warning staged-warning"><strong>These staged rows span multiple years:</strong> {targetYears.join(', ')}. Committing may update each of those years.</div>}
        {lockedTargets.length > 0 && <div className="warning staged-warning"><strong>Some staged rows target locked years:</strong> {lockedTargets.join(', ')}. Switch to each year, unlock it, then return to Staged to commit.</div>}
        {legacyTargets.length > 0 && <div className="warning staged-warning"><strong>Some staged rows target legacy years:</strong> {legacyTargets.join(', ')}. Legacy years cannot receive transactions; change or remove those rows before committing.</div>}
        {workspace.parseErrors.length > 0 && <div className="warning staged-warning"><strong>{workspace.parseErrors.length} rows could not be parsed.</strong>{workspace.parseErrors.slice(0, 4).map((issue, index) => <div key={index}>Line {issue.lineNumber}: {issue.message}</div>)}</div>}
        <section className="panel">
          <div className="panel-title">
            <div><h2>Staged rows</h2><p>{staged.length} rows waiting for review. Nothing is saved until you commit; skipped rows are discarded.</p></div>
            <div className="inline-actions">
              {hasStagedContent && <button className="button subtle" onClick={() => { workspace.setStaged([]); workspace.setParseErrors([]); setStagedFilterEpoch(epoch => epoch + 1); }}>Discard staged</button>}
              {stagedBulkButton.visible && <button className="button secondary" disabled={stagedBulkButton.disabled} onClick={openBulkEdit}>Bulk edit</button>}
              {staged.length > 0 && <button className="button primary" disabled={workspace.busy || blockedTargets.size > 0} onClick={() => void workspace.commitStaged()}>Commit {stagedTransactions} rows</button>}
            </div>
          </div>
          {staged.length > 0
            ? <>
              <div className="transaction-filters" role="group" aria-label="Filter staged transactions">
                <label className="transaction-search">Search staged rows<input type="search" value={stagedSearch} onChange={event => setStagedSearch(event.target.value)} placeholder="Description, notes, amount…" /></label>
                <label>From date<LongDateInput ariaLabel="Staged from date" value={stagedFromDate} onChange={setStagedFromDate} shortMonth /></label>
                <label>To date<LongDateInput ariaLabel="Staged to date" value={stagedToDate} onChange={setStagedToDate} shortMonth /></label>
                <label className="transaction-type-filter">Type<select value={stagedTypeFilter} onChange={event => setStagedTypeFilter(event.target.value as typeof stagedTypeFilter)}><option value="all">All types</option><option value="expense">Expense</option><option value="income">Income</option><option value="skip">Skip</option></select></label>
                <label>Category<select value={stagedCategoryFilter} onChange={event => setStagedCategoryFilter(event.target.value)}><option value="all">All categories</option>{stagedCategoryNames.map(category => <option key={category} value={category}>{category}</option>)}</select></label>
                <label className={`attention-filter ${stagedAttentionOnly ? 'active' : ''}`}><input type="checkbox" checked={stagedAttentionOnly} onChange={event => setStagedAttentionOnly(event.target.checked)} />Uncategorized</label>
                <button className={`clear-filters ${hasActiveStagedFilters ? '' : 'inactive'}`} aria-label="Clear staged filters" title="Clear filters" disabled={!hasActiveStagedFilters} aria-hidden={!hasActiveStagedFilters} tabIndex={hasActiveStagedFilters ? 0 : -1} onClick={() => { setStagedSearch(''); setStagedFromDate(''); setStagedToDate(''); setStagedTypeFilter('all'); setStagedCategoryFilter('all'); setStagedAttentionOnly(false); }}><svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><circle cx="8" cy="8" r="6.25" /><path d="m5.5 5.5 5 5m0-5-5 5" /></svg></button>
                <span className="transaction-result-count">Showing {stagedIndexes.length.toLocaleString()} of {staged.length.toLocaleString()}</span>
              </div>
              <TransactionTable
                rows={stagedIndexes.map(index => staged[index])}
                allowSkip
                emptyMessage={hasActiveStagedFilters ? 'No staged rows match these filters.' : undefined}
                categoryNames={stagedCategoryNames}
                onChange={(index, patch) => workspace.updateStagedRow(stagedIndexes[index], patch)}
                onDelete={index => {
                  const original = stagedIndexes[index];
                  stagedReview.removeIndexes([original]);
                  workspace.setStaged(staged.filter((_, rowIndex) => rowIndex !== original));
                }}
                onMakeRule={index => void makeRule(staged[stagedIndexes[index]])}
              />
            </>
            : <p className="muted">No rows to review. Import another CSV or discard the parse errors.</p>}
        </section>
      </>
      : !hasYears
      ? <section className="panel">
        <div className="panel-title">
          <div><h2>No years yet</h2><p className="muted">Import a bank CSV to create the first year.</p></div>
        </div>
      </section>
      : <>
        <div className="sub-tabs" role="tablist">
          <button role="tab" aria-selected={subTab === 'transactions'} className={`sub-tab ${subTab === 'transactions' ? 'active' : ''}`} onClick={() => setSubTab('transactions')}>Transactions</button>
          <button role="tab" aria-selected={subTab === 'categories'} className={`sub-tab ${subTab === 'categories' ? 'active' : ''}`} onClick={() => setSubTab('categories')}>Categories</button>
        </div>
        {subTab === 'categories'
          ? <CategoriesPanel workspace={workspace} previousYear={previousYear} />
          : <>
            <section className="panel">
              <div className="panel-title">
                <div>
                  <h2>{year} {workspace.legacy ? 'annual summary' : 'transactions'}</h2>
                  <p>{workspace.legacy
                    ? 'Legacy year: annual totals only.'
                    : `${rows.length.toLocaleString()} rows · ${workspace.locked ? 'locked, read-only' : 'changes save to the CSV file'}`}</p>
                </div>
                <div className="transaction-actions">
                  <div className="transaction-row-actions">
                    {!workspace.legacy && !workspace.locked && <button className="button primary" onClick={() => setAddingTransaction(true)}>＋ Add manual</button>}
                    {yearBulkButton.visible && <button className="button secondary" disabled={yearBulkButton.disabled} onClick={openBulkEdit}>Bulk edit</button>}
                  </div>
                  <div className="year-lock-action">{workspace.locked
                    ? <button className="button secondary" onClick={() => void workspace.unlockYear()}>Unlock year</button>
                    : <button className="button secondary" onClick={() => void workspace.lockYear()}>Lock year</button>}</div>
                </div>
              </div>
              {!workspace.legacy && <>
                <div className="transaction-filters" role="group" aria-label="Filter transactions">
                  <label className="transaction-search">Search transactions<input type="search" value={transactionSearch} onChange={event => setTransactionSearch(event.target.value)} placeholder="Description, notes, amount…" /></label>
                  <label>From date<LongDateInput ariaLabel="From date" value={fromDate} onChange={setFromDate} min={`${year}-01-01`} max={`${year}-12-31`} shortMonth /></label>
                  <label>To date<LongDateInput ariaLabel="To date" value={toDate} onChange={setToDate} min={`${year}-01-01`} max={`${year}-12-31`} shortMonth /></label>
                  <label className="transaction-type-filter">Type<select value={typeFilter} onChange={event => setTypeFilter(event.target.value as typeof typeFilter)}><option value="all">All types</option><option value="expense">Expense</option><option value="income">Income</option><option value="skip">Skip</option></select></label>
                   <label>Category<select value={categoryFilter} onChange={event => setCategoryFilter(event.target.value)}><option value="all">All categories</option>{categoryNames.map(category => <option key={category} value={category}>{category}</option>)}</select></label>
                  <label className={`attention-filter ${attentionOnly ? 'active' : ''}`}><input type="checkbox" checked={attentionOnly} onChange={event => setAttentionOnly(event.target.checked)} />Uncategorized</label>
                  <button className={`clear-filters ${hasActiveFilters ? '' : 'inactive'}`} aria-label="Clear filters" title="Clear filters" disabled={!hasActiveFilters} aria-hidden={!hasActiveFilters} tabIndex={hasActiveFilters ? 0 : -1} onClick={() => { setTransactionSearch(''); setFromDate(''); setToDate(''); setTypeFilter('all'); setCategoryFilter('all'); setAttentionOnly(false); }}><svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><circle cx="8" cy="8" r="6.25" /><path d="m5.5 5.5 5 5m0-5-5 5" /></svg></button>
                  <span className="transaction-result-count">Showing {visibleRows.length.toLocaleString()} of {rows.length.toLocaleString()}</span>
                </div>
                <TransactionTable
                  rows={visibleRows}
                  showYear={false}
                  emptyMessage={rows.length && hasActiveFilters ? 'No transactions match these filters.' : undefined}
                  readOnly={workspace.locked}
                  categoryNames={categoryNames}
                  onChange={(index, patch) => workspace.updateRow(originalIndex(index), patch)}
                  onCommit={(index, patch) => void workspace.persistRows(patch
                    ? rows.map((row, rowIndex) => rowIndex === originalIndex(index) ? { ...row, ...patch } : row)
                    : rows)}
                  onDelete={index => {
                    const original = originalIndex(index);
                    void workspace.persistRows(rows.filter((_, rowIndex) => rowIndex !== original)).then(saved => {
                      if (saved) transactionReview.removeIndexes([original]);
                    });
                  }}
                  onSplit={index => setSplitIndex(originalIndex(index))}
                  onMakeRule={index => void makeRule(rows[originalIndex(index)])}
                />
              </>}
            </section>
            {workspace.legacy && <LegacySummary year={year} />}
          </>}
      </>}
    {importing && <ImportDialog
      profiles={workspace.profiles}
      chooseFiles={workspace.chooseImportFiles}
      previewPath={workspace.previewImportPath}
      suggestProfile={workspace.suggestImportProfile}
      onStage={files => { workspace.stageImports(files); if (!staged.length) setStagedFilterEpoch(epoch => epoch + 1); setView('staged'); setImporting(false); }}
      onCancel={() => setImporting(false)}
    />}
    {splitIndex !== null && <SplitDialog
      transaction={rows[splitIndex]}
      categories={ruleCategories[rows[splitIndex].type as 'income' | 'expense']}
      previewAmount={workspace.previewSplitAmount}
      onCancel={() => setSplitIndex(null)}
      onSave={(amount, category) => { void workspace.splitRow(splitIndex, amount, category).then(saved => { if (saved) { transactionReview.insertAfter(splitIndex); setSplitIndex(null); } }); }}
    />}
    {addingTransaction && <ManualEntryDialog
      year={year}
      categories={ruleCategories}
      onCancel={() => setAddingTransaction(false)}
      onSave={transaction => { void workspace.persistRows([...rows, transaction]).then(saved => { if (saved) setAddingTransaction(false); }); }}
    />}
    {ruleDialog && <RuleDialog description={ruleDialog.description} initialPattern={ruleDialog.pattern} initialType={ruleDialog.type} initialCategory={ruleDialog.category} categories={ruleCategories} matches={workspace.countRuleMatches} onCancel={() => setRuleDialog(null)} onApply={workspace.applyRule} />}
    {bulkEditing && <BulkEditDialog
      rows={showingStaged ? staged : rows}
      year={showingStaged ? null : year}
      initialFilters={showingStaged
        ? { search: normalizedStagedSearch, fromDate: stagedFromDate, toDate: stagedToDate, type: stagedTypeFilter, category: stagedCategoryFilter, uncategorizedOnly: stagedAttentionOnly }
        : { search: normalizedSearch, fromDate, toDate, type: typeFilter, category: categoryFilter, uncategorizedOnly: attentionOnly }}
      categories={ruleCategories}
      defaultTargetCurrency={workspace.profiles[0]?.defaultCurrency || rows[0]?.currency || 'EUR'}
      previewConversion={workspace.previewBulkConversion}
      onApply={applyBulkEdit}
      onCancel={() => setBulkEditing(false)}
    />}
  </>;
}
