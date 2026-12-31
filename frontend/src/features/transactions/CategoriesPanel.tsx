import { useEffect, useState } from 'react';
import type { Workspace } from '../../app/useWorkspace';
import { EditableDropdown } from '../../components/EditableDropdown';
import { sortAlphabetically } from '../../utils/sortAlphabetically';
import { rulesTargeting, updateRulesForRename, type RenameRuleChoice } from './categoryRename';

type CategoryType = 'income' | 'expense';

export function CategoriesPanel({ workspace, previousYear }: {
  workspace: Pick<Workspace,
    'year' | 'locked' | 'legacy' | 'groups' | 'assignGroup' | 'addCategory' | 'removeCategory' | 'copyPreviousCategories' |
    'renameCategory' | 'rules' | 'setError'>;
  previousYear: number | null;
}) {
  const { year, locked, legacy, groups } = workspace;
  const expenseCategories = sortAlphabetically([...new Set([
    ...Object.keys(groups.categories.expense), ...groups.used,
  ])]);
  const incomeCategories = sortAlphabetically([...new Set([
    ...Object.keys(groups.categories.income), ...groups.incomeUsed,
  ])]);
  const groupNames = groups.globalGroups;
  const expenseUsed = new Set(groups.used);
  const incomeUsed = new Set(groups.incomeUsed);
  const [draftCategory, setDraftCategory] = useState('');
  const [draftGroup, setDraftGroup] = useState('');
  const [draftIncomeCategory, setDraftIncomeCategory] = useState('');
  const [pendingRename, setPendingRename] = useState<{
    type: CategoryType;
    from: string;
    to: string;
    matchingRules: typeof workspace.rules;
  } | null>(null);

  useEffect(() => setDraftCategory(''), [year]);
  useEffect(() => setDraftGroup(''), [year]);
  useEffect(() => setDraftIncomeCategory(''), [year]);

  const requestRename = (type: CategoryType, from: string, to: string) => {
    const matchingRules = rulesTargeting(workspace.rules, type, from);
    if (matchingRules.length) setPendingRename({ type, from, to, matchingRules });
    else void workspace.renameCategory(type, from, to, false);
  };

  const chooseRenameRuleAction = (choice: RenameRuleChoice) => {
    if (!pendingRename) return;
    const shouldUpdateRules = updateRulesForRename(choice);
    const pending = pendingRename;
    setPendingRename(null);
    if (shouldUpdateRules !== null) {
      void workspace.renameCategory(pending.type, pending.from, pending.to, shouldUpdateRules);
    }
  };

  const addExpenseDraft = () => {
    const category = draftCategory.trim();
    const group = draftGroup.trim();
    if (!category) return;
    if (group) void workspace.assignGroup(category, group);
    else void workspace.addCategory('expense', category);
    setDraftCategory('');
    setDraftGroup('');
  };

  const addIncomeDraft = () => {
    const category = draftIncomeCategory.trim();
    if (!category) return;
    void workspace.addCategory('income', category);
    setDraftIncomeCategory('');
  };

  const readOnly = locked || legacy;

  return <section className="panel">
    <div className="panel-title">
      <div>
        <h2>Categories for {year}</h2>
        <p>Maintain separate income and expense categories.{readOnly ? ' Read-only.' : ' Changes save immediately.'}</p>
      </div>
      {!readOnly && previousYear !== null && <button className="button secondary" onClick={() => void workspace.copyPreviousCategories()}>Copy categories from {previousYear}</button>}
    </div>
    <div className="category-panels">
      <section className="category-list-panel">
        <div className="panel-title"><div><h2>Expense categories</h2><p>Each expense category folds into one group.</p></div></div>
        {expenseCategories.length === 0
          ? <p className="muted">No expense categories yet. Add one below, or import transactions.</p>
          : <div className="table-scroll">
            <table className="data-table category-table">
              <thead><tr><th>Category</th><th>Group</th><th>Status</th><th aria-label="Actions" /></tr></thead>
              <tbody>{expenseCategories.map(category => <CategoryRow
                key={category}
                category={category}
                group={groups.mapped[category] ?? ''}
                groupNames={groupNames}
                inUse={expenseUsed.has(category)}
                readOnly={readOnly}
                type="expense"
                onGroup={group => void workspace.assignGroup(category, group)}
                onRename={to => requestRename('expense', category, to)}
                onRemove={() => void workspace.removeCategory(category, 'expense')}
                onInvalid={workspace.setError}
              />)}</tbody>
            </table>
          </div>}
        {!readOnly && <div className="category-draft">
          <input aria-label="New expense category" placeholder="New expense category" value={draftCategory} onChange={event => setDraftCategory(event.target.value)} />
          <EditableDropdown ariaLabel="Group for new expense category" value={draftGroup} options={groupNames} placeholder="Group (optional)" onChange={setDraftGroup} onKeyDown={event => { if (event.key === 'Enter') addExpenseDraft(); }} />
          <button className="button secondary" disabled={!draftCategory.trim()} onClick={addExpenseDraft}>Add category</button>
        </div>}
      </section>
      <section className="category-list-panel">
        <div className="panel-title"><div><h2>Income categories</h2><p>Income has no group; totals are analyzed by category.</p></div></div>
        {incomeCategories.length === 0
          ? <p className="muted">No income categories yet. Add one below, or categorize an income transaction.</p>
          : <div className="table-scroll">
            <table className="data-table category-table income-category-table">
              <thead><tr><th>Category</th><th>Status</th><th aria-label="Actions" /></tr></thead>
              <tbody>{incomeCategories.map(category => <IncomeCategoryRow
                key={category}
                category={category}
                inUse={incomeUsed.has(category)}
                readOnly={readOnly}
                onRename={to => requestRename('income', category, to)}
                onRemove={() => void workspace.removeCategory(category, 'income')}
                onInvalid={workspace.setError}
              />)}</tbody>
            </table>
          </div>}
        {!readOnly && <div className="category-draft income-category-draft">
          <input aria-label="New income category" placeholder="New income category" value={draftIncomeCategory} onChange={event => setDraftIncomeCategory(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') addIncomeDraft(); }} />
          <button className="button secondary" disabled={!draftIncomeCategory.trim()} onClick={addIncomeDraft}>Add category</button>
        </div>}
      </section>
    </div>
    {pendingRename && <div className="modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setPendingRename(null); }}>
      <section className="panel modal-panel wide rename-rules-dialog" role="dialog" aria-modal="true" aria-labelledby="rename-rules-title">
        <div className="panel-title"><div><h2 id="rename-rules-title">Update matching {pendingRename.type} rules?</h2><p>“{pendingRename.from}” is targeted by these global rules:</p></div></div>
        <ul>{pendingRename.matchingRules.map((rule, index) => <li key={`${rule.pattern}-${index}`}><code>{rule.pattern}</code> → {rule.category}</li>)}</ul>
        <p>Updating them changes future imports into any year. Already committed transactions are not changed.</p>
        <div className="form-footer">
          <button className="button subtle" onClick={() => chooseRenameRuleAction('cancel')}>Cancel rename</button>
          <button className="button secondary" onClick={() => chooseRenameRuleAction('keep')}>Rename; keep rules</button>
          <button className="button primary" onClick={() => chooseRenameRuleAction('update')}>Rename and update all</button>
        </div>
      </section>
    </div>}
  </section>;
}

function CategoryRow({ category, group, groupNames, inUse, readOnly, onGroup, onRename, onRemove, onInvalid }: {
  category: string;
  group: string;
  groupNames: string[];
  inUse: boolean;
  readOnly: boolean;
  type: 'expense';
  onGroup: (group: string) => void;
  onRename: (to: string) => void;
  onRemove: () => void;
  onInvalid: (message: string) => void;
}) {
  const [name, setName] = useState(category);
  const [draftGroup, setDraftGroup] = useState(group);
  useEffect(() => setName(category), [category]);
  useEffect(() => setDraftGroup(group), [group]);

  const commitName = () => {
    const next = name.trim();
    if (!next) { setName(category); onInvalid('A category name cannot be empty.'); return; }
    if (next !== category) {
      setName(category);
      onRename(next);
    }
  };
  const commitGroupValue = (value: string) => {
    const next = value.trim();
    if (!next) { setDraftGroup(group); onInvalid(`Choose a group for ${category}.`); return; }
    if (next !== group) onGroup(next);
  };
  return <tr>
    <td><input aria-label={`Expense category ${category}`} value={name} disabled={readOnly} onChange={event => setName(event.target.value)} onBlur={commitName} /></td>
    <td><EditableDropdown ariaLabel={`Group for ${category}`} value={draftGroup} options={groupNames} disabled={readOnly} className={draftGroup ? '' : 'missing-group'} onChange={setDraftGroup} onCommit={commitGroupValue} /></td>
    <td className="readonly-cell">{inUse ? 'in use' : 'not used yet'}</td>
    <td className="row-actions">{!readOnly && !inUse && <button className="icon-button danger" aria-label={`Remove expense category ${category}`} title="Remove" onClick={onRemove}>×</button>}</td>
  </tr>;
}

function IncomeCategoryRow({ category, inUse, readOnly, onRename, onRemove, onInvalid }: {
  category: string;
  inUse: boolean;
  readOnly: boolean;
  onRename: (to: string) => void;
  onRemove: () => void;
  onInvalid: (message: string) => void;
}) {
  const [name, setName] = useState(category);
  useEffect(() => setName(category), [category]);
  const commitName = () => {
    const next = name.trim();
    if (!next) { setName(category); onInvalid('A category name cannot be empty.'); return; }
    if (next !== category) {
      setName(category);
      onRename(next);
    }
  };
  return <tr>
    <td><input aria-label={`Income category ${category}`} value={name} disabled={readOnly} onChange={event => setName(event.target.value)} onBlur={commitName} /></td>
    <td className="readonly-cell">{inUse ? 'in use' : 'not used yet'}</td>
    <td className="row-actions">{!readOnly && !inUse && <button className="icon-button danger" aria-label={`Remove income category ${category}`} title="Remove" onClick={onRemove}>×</button>}</td>
  </tr>;
}
