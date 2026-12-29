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
    ? 'Applies to either income or expense descriptions.'
    : `Evaluated only for ${kind} transactions.`;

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
  workspace: Pick<Workspace, 'rules' | 'rulesRevision' | 'deleteRule' | 'reloadRules' | 'error'>;
}) {
  const [pending, setPending] = useState<(IndexedRule & { revision: string }) | null>(null);
  const [deleting, setDeleting] = useState(false);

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
        <p>Rules are global and affect future imports, not committed transactions. Income and expense rules use the amount-sign type; skip rules apply to either type. Patterns match descriptions as substrings; the longest match wins.</p>
      </div><button className="button secondary" onClick={() => void workspace.reloadRules()}>Reload rules</button></div>
      <p className="rules-help">Create rules from a transaction or staged row with <strong>Make a rule</strong>. To change a pattern or target, delete the rule and create a replacement from a row. A year-specific category rename can also offer to update matching expense-rule targets.</p>
    </section>
    <RuleTable title="Income rules" kind="income" rules={workspace.rules} onDelete={(index, rule) => setPending({ index, rule, revision: workspace.rulesRevision })} />
    <RuleTable title="Expense rules" kind="expense" rules={workspace.rules} onDelete={(index, rule) => setPending({ index, rule, revision: workspace.rulesRevision })} />
    <RuleTable title="Skip rules" kind="skip" rules={workspace.rules} onDelete={(index, rule) => setPending({ index, rule, revision: workspace.rulesRevision })} />
    {pending && <div className="modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) choose('cancel'); }}>
      <section className="panel modal-panel" role="dialog" aria-modal="true" aria-labelledby="delete-rule-title">
        <h2 id="delete-rule-title">Delete this rule?</h2>
        <p>It will no longer match future imports. Existing transactions are not changed.</p>
        <dl className="rule-confirm-details">
          <dt>Pattern</dt><dd><code>{pending.rule.pattern}</code></dd>
          <dt>Rule set</dt><dd>{pending.rule.type}</dd>
          {pending.rule.type !== 'skip' && <><dt>Category</dt><dd>{pending.rule.category ?? ''}</dd></>}
        </dl>
        {workspace.error && <div className="rule-delete-error"><p className="field-error" role="alert">{workspace.error}</p><button className="button secondary" disabled={deleting} onClick={() => { void workspace.reloadRules().then(reloaded => { if (reloaded) setPending(null); }); }}>Reload current rules</button></div>}
        <div className="form-footer">
          <button className="button secondary" disabled={deleting} onClick={() => choose('cancel')}>Cancel</button>
          <button className="button primary" disabled={deleting} onClick={() => choose('confirm')}>{deleting ? 'Deleting…' : 'Delete rule'}</button>
        </div>
      </section>
    </div>}
  </>;
}
