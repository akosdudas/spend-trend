import { useEffect, useState } from 'react';
import type { CategoryRule, RuleMatchCounts } from '../../types';

export function RuleDialog({ description, initialPattern, initialType, initialCategory, categories, matches, onCancel, onApply }: {
  description: string;
  initialPattern: string;
  initialType: CategoryRule['type'];
  initialCategory: string;
  categories: Record<'income' | 'expense', string[]>;
  matches: (pattern: string, type: CategoryRule['type']) => Promise<RuleMatchCounts>;
  onCancel: () => void;
  onApply: (rule: CategoryRule, saveRule: boolean) => Promise<boolean>;
}) {
  const [pattern, setPattern] = useState(initialPattern);
  const [type, setType] = useState<CategoryRule['type']>(initialType);
  const [category, setCategory] = useState(initialCategory);
  const [saveRule, setSaveRule] = useState(true);
  const [counts, setCounts] = useState<RuleMatchCounts | null>(null);
  const [countError, setCountError] = useState('');

  useEffect(() => {
    let stale = false;
    setCounts(null);
    setCountError('');
    void matches(pattern, type).then(result => {
      if (!stale) setCounts(result);
    }).catch(error => {
      if (!stale) setCountError(error instanceof Error ? error.message : String(error));
    });
    return () => { stale = true; };
  }, [matches, pattern, type]);

  const submit = async () => {
    const saved = await onApply({ pattern, type, category: type === 'skip' ? null : category }, saveRule);
    if (saved) onCancel();
  };

  const availableCategories = type === 'skip' ? [] : categories[type];
  const canApply = pattern.trim().length > 0 && (type === 'skip' || category.length > 0);

  return <div className="modal-backdrop" role="presentation"><section className="panel modal-panel" role="dialog" aria-modal="true" aria-labelledby="rule-title"><h2 id="rule-title">Make a rule from this row</h2><p>Matches {counts ? `${counts.staged} staged rows and ${counts.committed} committed rows in the selected year.` : countError || 'Checking matching rows…'}</p><label>Pattern<input value={pattern} onChange={event => setPattern(event.target.value)} /></label><label>Rule set<select value={type} onChange={event => { const nextType = event.target.value as CategoryRule['type']; setType(nextType); if (nextType !== 'skip' && !categories[nextType].includes(category)) setCategory(''); }}><option value="income">Income</option><option value="expense">Expense</option><option value="skip">Skip</option></select></label>{type !== 'skip' && <label>Category<select value={category} onChange={event => setCategory(event.target.value)}><option value="">Select a category…</option>{availableCategories.map(name => <option key={name} value={name}>{name}</option>)}</select></label>}<label className="checkbox-row"><input type="checkbox" checked={saveRule} onChange={event => setSaveRule(event.target.checked)} /> Save rule for future imports</label><div className="form-footer"><span className="muted">{description}</span><div className="inline-actions"><button className="button secondary" onClick={onCancel}>Cancel</button><button className="button primary" disabled={!canApply} onClick={() => void submit()}>Apply rule</button></div></div></section></div>;
}
