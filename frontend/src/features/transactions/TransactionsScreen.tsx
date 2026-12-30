import { useState } from 'react';
import type { CategoryRule, Transaction } from '../../types';
import type { Workspace } from '../../app/useWorkspace';
import { CategoriesPanel } from './CategoriesPanel';
import { ImportDialog } from './ImportDialog';
import { LegacySummary } from './LegacySummary';
import { ManualEntryDialog } from './ManualEntryDialog';
import { RuleDialog } from './RuleDialog';
import { SplitDialog } from './SplitDialog';
import { TransactionTable } from './TransactionTable';
import { YearStrip } from './YearStrip';

type SubTab = 'transactions' | 'categories';
type TransactionsView = 'year' | 'staged';

export function TransactionsScreen({ workspace }: {
  workspace: Pick<Workspace,
    'rows' | 'staged' | 'parseErrors' | 'profiles' | 'year' | 'years' | 'locked' | 'legacy' | 'busy' |
     'groups' | 'rules' | 'assignGroup' | 'removeCategory' | 'copyPreviousCategories' | 'renameCategory' | 'setError' |
    'setStaged' | 'setParseErrors' | 'suggestRulePattern' | 'chooseImportFiles' | 'previewImportPath' | 'suggestImportProfile' |
    'selectYear' | 'persistRows' | 'updateRow' | 'updateStagedRow' | 'stageImports' |
     'commitStaged' | 'countRuleMatches' | 'applyRule' | 'splitRow' | 'previewSplitAmount' | 'lockYear' | 'unlockYear'
  >;
}) {
  const [subTab, setSubTab] = useState<SubTab>('transactions');
  const [view, setView] = useState<TransactionsView>('year');
  const [importing, setImporting] = useState(false);
  const [attentionOnly, setAttentionOnly] = useState(false);
  const [stagedAttentionOnly, setStagedAttentionOnly] = useState(false);
  const [splitIndex, setSplitIndex] = useState<number | null>(null);
  const [addingTransaction, setAddingTransaction] = useState(false);
  const [ruleDialog, setRuleDialog] = useState<{
    description: string;
    pattern: string;
    type: CategoryRule['type'];
    category: string;
  } | null>(null);
  const { rows, staged, year } = workspace;
  const categoryNames = [...new Set([...Object.keys(workspace.groups.mapped), ...workspace.groups.used])].sort();
  const ruleCategories: Record<'income' | 'expense', string[]> = {
    income: [...new Set([
      ...rows.filter(row => row.type === 'income').map(row => row.category),
      ...staged.filter(row => row.type === 'income').map(row => row.category),
      ...workspace.rules.filter(rule => rule.type === 'income').map(rule => rule.category ?? ''),
    ].filter(Boolean))].sort(),
    expense: [...new Set([
      ...categoryNames,
      ...rows.filter(row => row.type === 'expense').map(row => row.category),
      ...staged.filter(row => row.type === 'expense').map(row => row.category),
      ...workspace.rules.filter(rule => rule.type === 'expense').map(rule => rule.category ?? ''),
    ].filter(Boolean))].sort(),
  };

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

  const visibleRows = attentionOnly ? rows.filter(row => !row.category.trim()) : rows;
  const originalIndex = (visibleIndex: number) => attentionOnly
    ? rows.findIndex(row => row === visibleRows[visibleIndex])
    : visibleIndex;
  const needsAttention = (row: Transaction) => row.type !== 'skip' && !row.category.trim();
  const stagedIndexes = staged.flatMap((row, index) => !stagedAttentionOnly || needsAttention(row) ? [index] : []);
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
        void workspace.selectYear(selected);
      }}
      onSelectStaged={() => setView('staged')}
      onImport={() => setImporting(true)}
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
              {staged.length > 0 && <button className="button secondary" onClick={() => setStagedAttentionOnly(!stagedAttentionOnly)}>{stagedAttentionOnly ? 'Show all staged rows' : 'Needs attention'}</button>}
              {hasStagedContent && <button className="button subtle" onClick={() => { workspace.setStaged([]); workspace.setParseErrors([]); }}>Discard staged</button>}
              {staged.length > 0 && <button className="button primary" disabled={workspace.busy || blockedTargets.size > 0} onClick={() => void workspace.commitStaged()}>Commit {stagedTransactions} rows</button>}
            </div>
          </div>
          {staged.length > 0
            ? <TransactionTable
              rows={stagedIndexes.map(index => staged[index])}
              allowSkip
              categoryNames={categoryNames}
              onChange={(index, patch) => workspace.updateStagedRow(stagedIndexes[index], patch)}
              onDelete={index => workspace.setStaged(staged.filter((_, rowIndex) => rowIndex !== stagedIndexes[index]))}
              onMakeRule={index => void makeRule(staged[stagedIndexes[index]])}
            />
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
                <div className="inline-actions">
                  {!workspace.legacy && <button className="button secondary" onClick={() => setAttentionOnly(!attentionOnly)}>{attentionOnly ? 'Show all rows' : 'Needs attention'}</button>}
                  {!workspace.legacy && !workspace.locked && <button className="button primary" onClick={() => setAddingTransaction(true)}>＋ Add manual</button>}
                  {workspace.locked
                    ? <button className="button secondary" onClick={() => void workspace.unlockYear()}>Unlock year</button>
                    : <button className="button secondary" onClick={() => void workspace.lockYear()}>Lock year</button>}
                </div>
              </div>
              {!workspace.legacy && <TransactionTable
                rows={visibleRows}
                readOnly={workspace.locked}
                categoryNames={categoryNames}
                onChange={(index, patch) => workspace.updateRow(originalIndex(index), patch)}
               onCommit={(index, patch) => void workspace.persistRows(patch
                 ? rows.map((row, rowIndex) => rowIndex === index ? { ...row, ...patch } : row)
                 : rows)}
                onDelete={index => void workspace.persistRows(rows.filter((_, rowIndex) => rowIndex !== originalIndex(index)))}
                onSplit={index => setSplitIndex(originalIndex(index))}
                onMakeRule={index => void makeRule(rows[originalIndex(index)])}
              />}
            </section>
            {workspace.legacy && <LegacySummary year={year} />}
          </>}
      </>}
    {importing && <ImportDialog
      profiles={workspace.profiles}
      chooseFiles={workspace.chooseImportFiles}
      previewPath={workspace.previewImportPath}
      suggestProfile={workspace.suggestImportProfile}
      onStage={files => { workspace.stageImports(files); setView('staged'); setImporting(false); }}
      onCancel={() => setImporting(false)}
    />}
    {splitIndex !== null && <SplitDialog
      transaction={rows[splitIndex]}
      categories={ruleCategories[rows[splitIndex].type as 'income' | 'expense']}
      previewAmount={workspace.previewSplitAmount}
      onCancel={() => setSplitIndex(null)}
      onSave={(amount, category) => { void workspace.splitRow(splitIndex, amount, category).then(saved => { if (saved) setSplitIndex(null); }); }}
    />}
    {addingTransaction && <ManualEntryDialog
      year={year}
      categories={ruleCategories}
      onCancel={() => setAddingTransaction(false)}
      onSave={transaction => { void workspace.persistRows([...rows, transaction]).then(saved => { if (saved) setAddingTransaction(false); }); }}
    />}
    {ruleDialog && <RuleDialog description={ruleDialog.description} initialPattern={ruleDialog.pattern} initialType={ruleDialog.type} initialCategory={ruleDialog.category} categories={ruleCategories} matches={workspace.countRuleMatches} onCancel={() => setRuleDialog(null)} onApply={workspace.applyRule} />}
  </>;
}
