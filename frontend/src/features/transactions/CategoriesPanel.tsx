import { useEffect, useState } from 'react';
import type { Workspace } from '../../app/useWorkspace';
import { expenseRulesTargeting, updateRulesForRename, type RenameRuleChoice } from './categoryRename';

export function CategoriesPanel({ workspace, previousYear }: {
  workspace: Pick<Workspace,
    'year' | 'locked' | 'legacy' | 'groups' | 'assignGroup' | 'removeCategory' | 'copyPreviousCategories' |
    'renameCategory' | 'rules' | 'setError'>;
  previousYear: number | null;
}) {
  const { year, locked, legacy, groups } = workspace;
  const categories = [...new Set([...Object.keys(groups.mapped), ...groups.used])].sort();
  const groupNames = groups.globalGroups;
  const used = new Set(groups.used);
  const [draftCategory, setDraftCategory] = useState('');
  const [draftGroup, setDraftGroup] = useState('');
  const [pendingRename, setPendingRename] = useState<{ from: string; to: string; matchingRules: typeof workspace.rules } | null>(null);

  const requestRename = (from: string, to: string) => {
    const matchingRules = expenseRulesTargeting(workspace.rules, from);
    if (matchingRules.length) setPendingRename({ from, to, matchingRules });
    else void workspace.renameCategory(from, to, false);
  };

  const chooseRenameRuleAction = (choice: RenameRuleChoice) => {
    if (!pendingRename) return;
    const shouldUpdateRules = updateRulesForRename(choice);
    const pending = pendingRename;
    setPendingRename(null);
    if (shouldUpdateRules !== null) {
      void workspace.renameCategory(pending.from, pending.to, shouldUpdateRules);
    }
  };

  const addDraft = () => {
    const category = draftCategory.trim();
    const group = draftGroup.trim();
    if (!category || !group) return;
    void workspace.assignGroup(category, group);
    setDraftCategory('');
    setDraftGroup('');
  };

  return <section className="panel">
    <div className="panel-title">
      <div>
        <h2>Categories for {year}</h2>
        <p>Each expense category has one group. Set them up ahead of time or add them while categorising; changes save immediately.{locked ? ' Locked: read-only.' : ''}</p>
      </div>
      {!locked && previousYear !== null && <button className="button secondary" onClick={() => void workspace.copyPreviousCategories()}>Copy from {previousYear}</button>}
    </div>
    <datalist id="category-group-options">{groupNames.map(name => <option key={name} value={name} />)}</datalist>
    {categories.length === 0
      ? <p className="muted">No categories yet. Add one below, or import transactions.</p>
      : <div className="table-scroll">
        <table className="data-table category-table">
          <thead><tr><th>Category</th><th>Group</th><th>Status</th><th aria-label="Actions" /></tr></thead>
          <tbody>{categories.map(category => <CategoryRow
            key={category}
            category={category}
            group={groups.mapped[category] ?? ''}
            inUse={used.has(category)}
            readOnly={locked}
            renameable={!legacy}
            onGroup={group => void workspace.assignGroup(category, group)}
            onRename={to => requestRename(category, to)}
            onRemove={() => void workspace.removeCategory(category)}
            onInvalid={workspace.setError}
          />)}</tbody>
        </table>
      </div>}
    {!locked && <div className="category-draft">
      <input aria-label="New category" placeholder="New category" value={draftCategory} onChange={event => setDraftCategory(event.target.value)} />
      <input aria-label="Group for new category" list="category-group-options" placeholder="Group" value={draftGroup} onChange={event => setDraftGroup(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') addDraft(); }} />
      <button className="button secondary" disabled={!draftCategory.trim() || !draftGroup.trim()} onClick={addDraft}>Add category</button>
    </div>}
    {pendingRename && <div className="modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setPendingRename(null); }}>
      <section className="panel modal-panel wide rename-rules-dialog" role="dialog" aria-modal="true" aria-labelledby="rename-rules-title">
        <div className="panel-title"><div><h2 id="rename-rules-title">Update matching expense rules?</h2><p>“{pendingRename.from}” is targeted by these global rules:</p></div></div>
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

function CategoryRow({ category, group, inUse, readOnly, renameable, onGroup, onRename, onRemove, onInvalid }: {
  category: string;
  group: string;
  inUse: boolean;
  readOnly: boolean;
  renameable: boolean;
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
  const commitGroup = () => {
    const next = draftGroup.trim();
    if (!next) { setDraftGroup(group); onInvalid(`Choose a group for ${category}.`); return; }
    if (next !== group) onGroup(next);
  };

  return <tr>
    <td><input aria-label={`Category ${category}`} value={name} disabled={readOnly || !renameable} onChange={event => setName(event.target.value)} onBlur={commitName} /></td>
    <td><input aria-label={`Group for ${category}`} list="category-group-options" placeholder="Choose group" value={draftGroup} disabled={readOnly} className={draftGroup ? '' : 'missing-group'} onChange={event => setDraftGroup(event.target.value)} onBlur={commitGroup} /></td>
    <td className="readonly-cell">{inUse ? 'in use' : 'not used yet'}</td>
    <td className="row-actions">{!readOnly && !inUse && <button className="icon-button danger" aria-label={`Remove ${category}`} title="Remove" onClick={onRemove}>×</button>}</td>
  </tr>;
}
