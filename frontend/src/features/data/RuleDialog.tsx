import { useEffect, useState } from 'react';
import type { CategoryRule, RuleMatchCounts } from '../../types';

export function RuleDialog({ description, initialPattern, initialType, initialCategory, matches, onCancel, onApply }: {
  description: string;
  initialPattern: string;
  initialType: CategoryRule['type'];
  initialCategory: string;
  matches: (pattern: string) => Promise<RuleMatchCounts>;
  onCancel: () => void;
  onApply: (rule: CategoryRule, saveRule: boolean) => Promise<boolean>;
}) {
  const [pattern, setPattern] = useState(initialPattern);
  const [kind, setKind] = useState<CategoryRule['type']>(initialType);
  const [category, setCategory] = useState(initialCategory);
  const [saveRule, setSaveRule] = useState(true);
  const [counts, setCounts] = useState<RuleMatchCounts | null>(null);
  const [countError, setCountError] = useState('');

  useEffect(() => {
    let stale = false;
    setCounts(null);
    setCountError('');
    void matches(pattern).then(result => {
      if (!stale) setCounts(result);
    }).catch(error => {
      if (!stale) setCountError(error instanceof Error ? error.message : String(error));
    });
    return () => { stale = true; };
  }, [matches, pattern]);

  const submit = async () => {
    const saved = await onApply({ pattern, type: kind, category: kind === 'skip' ? null : category }, saveRule);
    if (saved) onCancel();
  };

  return <div className="modal-backdrop" role="presentation"><section className="panel modal-panel" role="dialog" aria-modal="true" aria-labelledby="rule-title"><h2 id="rule-title">Make a rule from this row</h2><p>Matches {counts ? `${counts.staged} staged rows and ${counts.committed} committed rows in the selected year.` : countError || 'Checking matching rows…'}</p><label>Pattern<input value={pattern} onChange={event => setPattern(event.target.value)} /></label><label>Type<select value={kind} onChange={event => setKind(event.target.value as CategoryRule['type'])}><option value="expense">Expense</option><option value="income">Income</option><option value="skip">Skip</option></select></label>{kind !== 'skip' && <label>Category<input value={category} onChange={event => setCategory(event.target.value)} /></label>}<label className="checkbox-row"><input type="checkbox" checked={saveRule} onChange={event => setSaveRule(event.target.checked)} /> Save rule for future imports</label><div className="form-footer"><span className="muted">{description}</span><div className="inline-actions"><button className="button secondary" onClick={onCancel}>Cancel</button><button className="button primary" onClick={() => void submit()}>Apply rule</button></div></div></section></div>;
}
