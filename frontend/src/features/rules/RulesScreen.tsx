import { useState } from 'react';
import type { CategoryRule, RuleType } from '../../types';
import type { Workspace } from '../../app/useWorkspace';
import { commitRuleDeletion, indexedRulesOfType, runRuleDeleteChoice, type IndexedRule } from './ruleReview';

function RuleTable({ title, kind, rules, onDelete }: {
  title: string;
  kind: RuleType;
  rules: CategoryRule[];
  onDelete: (index: number, rule: CategoryRule) => void;
}) {
  const indexed = indexedRulesOfType(rules, kind);
  const description = kind === 'skip'
    ? 'Marks every matching description as Skip and clears its category.'
    : `Assigns ${kind} and the category to every matching description.`;

  return <section className="panel">
    <div className="panel-title"><div><h2>{title}</h2><p>{description}</p></div></div>
    {indexed.length ? <div className="table-scroll"><table className="data-table rule-table"><thead><tr><th>Pattern</th>{kind !== 'skip' && <th>Category</th>}<th aria-label="Actions" /></tr></thead><tbody>
      {indexed.map(({ index, rule }: IndexedRule) => <tr key={`${kind}-${index}`}>
        <td><code>{rule.pattern}</code></td>
        {kind !== 'skip' && <td>{rule.category ?? ''}</td>}
        <td className="rule-actions"><button className="icon-button danger" aria-label={`Delete ${title.toLowerCase()} rule ${index + 1}`} onClick={() => onDelete(index, rule)}>×</button></td>
      </tr>)}
    </tbody></table></div> : <p className="rule-empty">No {title.toLowerCase()} yet.</p>}
    <div className="form-footer"><span>Longest matching pattern wins; ties follow rules.json order.</span></div>
  </section>;
}

export function RulesScreen({ workspace }: {
  workspace: Pick<Workspace, 'rules' | 'rulesRevision' | 'ruleConflicts' | 'deleteRule' | 'error'>;
}) {
  const [pending, setPending] = useState<(IndexedRule & { revision: string }) | null>(null);
  const [deleting, setDeleting] = useState(false);
  const conflicts = workspace.ruleConflicts;

  const confirmDelete = async () => {
    if (!pending || deleting) return;
    setDeleting(true);
    try {
      await commitRuleDeletion(
        () => workspace.deleteRule(pending.index, pending.revision),
        () => setPending(null),
      );
    } finally {
      setDeleting(false);
    }
  };

  const choose = (choice: 'confirm' | 'cancel') => {
    if (choice === 'cancel') {
      if (!deleting) setPending(null);
      return;
    }
    runRuleDeleteChoice(choice, () => { void confirmDelete(); });
  };

  return <>
    <section className="panel">
      <div className="panel-title"><div>
        <h2>Categorization rules</h2>
        <p>Rules are global and affect future imports, not committed transactions. Every rule matches descriptions regardless of amount sign or current type. The winning rule assigns its type and category; Skip clears the category. Patterns match as substrings; the longest match wins and ties follow rules.json order.</p>
      </div></div>
      <p className="rules-help">Create rules from a transaction or staged row with <strong>Make a rule</strong>. To change a pattern or target, delete the rule and create a replacement from a row. A year-specific category rename can also offer to update matching expense-rule targets.</p>
    </section>
    {conflicts.length > 0 && <section className="panel" role="alert">
      <div className="panel-title"><div><h2>Conflicting rule patterns</h2><p>These normalized patterns have different assigned types or categories. All rules remain active and ties still follow rules.json order; delete or replace conflicts to remove the ambiguity.</p></div></div>
      <ul>{conflicts.map(pattern => <li key={pattern}><code>{pattern}</code></li>)}</ul>
    </section>}
    <RuleTable title="Income rules" kind="income" rules={workspace.rules} onDelete={(index, rule) => setPending({ index, rule, revision: workspace.rulesRevision })} />
    <RuleTable title="Expense rules" kind="expense" rules={workspace.rules} onDelete={(index, rule) => setPending({ index, rule, revision: workspace.rulesRevision })} />
    <RuleTable title="Skip rules" kind="skip" rules={workspace.rules} onDelete={(index, rule) => setPending({ index, rule, revision: workspace.rulesRevision })} />
    {pending && <div className="modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) choose('cancel'); }}>
      <section className="panel modal-panel" role="dialog" aria-modal="true" aria-labelledby="delete-rule-title">
        <h2 id="delete-rule-title">Delete this rule?</h2>
        <p>It will no longer match future imports. Existing transactions are not changed.</p>
        <dl className="rule-confirm-details">
          <dt>Pattern</dt><dd><code>{pending.rule.pattern}</code></dd>
          <dt>Assigns type</dt><dd>{pending.rule.type}</dd>
          {pending.rule.type !== 'skip' && <><dt>Category</dt><dd>{pending.rule.category ?? ''}</dd></>}
        </dl>
        {workspace.error && <p className="field-error" role="alert">{workspace.error}</p>}
        <div className="form-footer">
          <button className="button secondary" disabled={deleting} onClick={() => choose('cancel')}>Cancel</button>
          <button className="button primary" disabled={deleting} onClick={() => choose('confirm')}>{deleting ? 'Deleting…' : 'Delete rule'}</button>
        </div>
      </section>
    </div>}
  </>;
}
