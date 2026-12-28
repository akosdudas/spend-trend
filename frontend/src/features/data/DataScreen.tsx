import { useState } from 'react';
import type { CategoryRule, Transaction } from '../../types';
import type { Workspace } from '../../app/useWorkspace';
import { PageHeader } from '../../components/common';
import { ImportPanel } from './ImportPanel';
import { RuleDialog } from './RuleDialog';
import { SplitDialog } from './SplitDialog';
import { TransactionTable } from './TransactionTable';

function newTransaction(): Transaction {
  return {
    date: new Date().toISOString().slice(0, 10), amount: '0', currency: 'EUR',
    type: 'expense', rawDescription: '', category: '', notes: '',
  };
}

export function DataScreen({ workspace }: {
  workspace: Pick<Workspace,
    'rows' | 'staged' | 'parseErrors' | 'profiles' | 'year' | 'years' | 'locked' | 'legacy' | 'profileName' |
    'setStaged' | 'setParseErrors' | 'setProfileName' | 'setError' | 'suggestRulePattern' |
    'selectYear' | 'persistRows' | 'updateRow' | 'importFile' | 'commitStaged' | 'countRuleMatches' |
    'applyRule' | 'splitRow'
  >;
}) {
  const [attentionOnly, setAttentionOnly] = useState(false);
  const [splitIndex, setSplitIndex] = useState<number | null>(null);
  const [ruleDialog, setRuleDialog] = useState<{
    description: string;
    pattern: string;
    type: CategoryRule['type'];
    category: string;
  } | null>(null);

  const makeRuleFromRow = async (index: number) => {
    const source = workspace.rows[index];
    try {
      const pattern = await workspace.suggestRulePattern(source.rawDescription);
      setRuleDialog({
        description: source.rawDescription,
        pattern,
        type: source.type === 'skip' ? 'expense' : source.type,
        category: source.category,
      });
    } catch (cause) {
      workspace.setError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const visibleRows = attentionOnly
    ? workspace.rows.filter(row => !row.category.trim())
    : workspace.rows;
  const originalIndex = (visibleIndex: number) => attentionOnly
    ? workspace.rows.findIndex(row => row === visibleRows[visibleIndex])
    : visibleIndex;

  return <>
    <PageHeader title="Data" subtitle="Import, review, and edit your transaction records." actions={<><select className="year-select" value={workspace.year} onChange={event => void workspace.selectYear(Number(event.target.value))}><option value={workspace.year}>{workspace.year}{workspace.legacy ? ' (legacy)' : ''}</option>{workspace.years.filter(item => item.year !== workspace.year).map(item => <option key={item.year} value={item.year}>{item.year}{item.state === 'legacy' ? ' (legacy)' : ''}</option>)}</select><button className="button secondary" onClick={() => setAttentionOnly(!attentionOnly)}>{attentionOnly ? 'Show all rows' : 'Needs attention'}</button>{!workspace.locked && !workspace.legacy && <button className="button primary" onClick={() => void workspace.persistRows([...workspace.rows, newTransaction()])}>＋ Add row</button>}</>} />
    {!workspace.legacy && <ImportPanel profiles={workspace.profiles} profileName={workspace.profileName} setProfileName={workspace.setProfileName} onChoose={file => void workspace.importFile(file)} stagedCount={workspace.staged.length} onCommit={() => void workspace.commitStaged()} />}
    {workspace.parseErrors.length > 0 && <div className="warning"><strong>{workspace.parseErrors.length} rows could not be parsed.</strong>{workspace.parseErrors.slice(0, 4).map((issue, index) => <div key={index}>Line {issue.lineNumber}: {issue.message}</div>)}</div>}
    {workspace.staged.length > 0 && <section className="panel"><div className="panel-title"><div><h2>Staged rows</h2><p>Review and edit before committing. Blank categories are allowed; Skip rows are discarded.</p></div><button className="button subtle" onClick={() => { workspace.setStaged([]); workspace.setParseErrors([]); }}>Discard import</button></div><TransactionTable rows={workspace.staged} allowSkip onChange={(index, patch) => workspace.updateRow(index, patch, true)} onDelete={index => workspace.setStaged(workspace.staged.filter((_, rowIndex) => rowIndex !== index))} /></section>}
    {workspace.legacy
      ? <section className="panel"><h2>{workspace.year} is a legacy year</h2><p className="muted">It has annual totals only, so nothing can be added or imported. See Historical.</p></section>
      : <section className="panel"><div className="panel-title"><div><h2>{workspace.year} transactions</h2><p>{workspace.rows.length.toLocaleString()} rows · {workspace.locked ? 'locked, read-only (unlock it in Settings to edit)' : 'changes save to the CSV file'}</p></div></div><TransactionTable rows={visibleRows} readOnly={workspace.locked} onChange={(index, patch) => workspace.updateRow(originalIndex(index), patch)} onCommit={() => void workspace.persistRows(workspace.rows)} onDelete={index => void workspace.persistRows(workspace.rows.filter((_, rowIndex) => rowIndex !== originalIndex(index)))} onSplit={index => setSplitIndex(originalIndex(index))} onMakeRule={index => void makeRuleFromRow(originalIndex(index))} /></section>}
    {splitIndex !== null && <SplitDialog onCancel={() => setSplitIndex(null)} onSave={(amount, category) => { void workspace.splitRow(splitIndex, amount, category).then(saved => { if (saved) setSplitIndex(null); }); }} />}
    {ruleDialog && <RuleDialog description={ruleDialog.description} initialPattern={ruleDialog.pattern} initialType={ruleDialog.type} initialCategory={ruleDialog.category} matches={workspace.countRuleMatches} onCancel={() => setRuleDialog(null)} onApply={workspace.applyRule} />}
  </>;
}
