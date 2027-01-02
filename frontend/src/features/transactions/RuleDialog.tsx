import { useEffect, useState } from 'react';
import type { CategoryRule, RuleMatchCounts } from '../../types';
import { EditableDropdown } from '../../components/EditableDropdown';
import { typeChangePatch } from './categoryOptions';

export function RuleDialog({ description, initialPattern, initialType, initialCategory, categories, matches, onCancel, onApply }: {
  description: string;
  initialPattern: string;
  initialType: CategoryRule['type'];
  initialCategory: string;
  categories: Record<'income' | 'expense', string[]>;
  matches: (pattern: string) => Promise<RuleMatchCounts>;
  onCancel: () => void;
  onApply: (rule: CategoryRule, saveRule: boolean) => Promise<boolean>;
}) {
  const [pattern, setPattern] = useState(initialPattern);
  const [type, setType] = useState<CategoryRule['type']>(initialType);
  const [category, setCategory] = useState(initialCategory);
  const [applying, setApplying] = useState(false);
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

  const submit = async (saveRule: boolean) => {
    if (applying) return;
    setApplying(true);
    const applied = await onApply({ pattern, type, category: type === 'skip' ? null : category }, saveRule);
    setApplying(false);
    if (applied) onCancel();
  };

  const availableCategories = type === 'skip' ? [] : categories[type];
  const canApply = pattern.trim().length > 0 && (type === 'skip' || category.length > 0);

  return <div className="modal-backdrop" role="presentation"><section className="panel modal-panel rule-dialog" role="dialog" aria-modal="true" aria-labelledby="rule-title"><h2 id="rule-title">Make a rule from this row</h2><p>Description matches: {counts ? `${counts.staged} staged rows and ${counts.committed} committed rows in the selected year.` : countError || 'Checking matching rows…'}</p><p className="muted">Counts include every current type. Applying updates both type and category on staged matches; Skip clears the category.</p><label>Pattern<input value={pattern} onChange={event => setPattern(event.target.value)} /></label><label>Assign type<select value={type} onChange={event => { const next = typeChangePatch(event.target.value as CategoryRule['type']); setType(next.type); setCategory(next.category); }}><option value="income">Income</option><option value="expense">Expense</option><option value="skip">Skip</option></select></label>{type !== 'skip' && <label>Category<EditableDropdown ariaLabel="Category" value={category} options={availableCategories} placeholder="Select or type a category" onChange={setCategory} /></label>}<div className="form-footer"><span className="muted">{description}</span><div className="inline-actions"><button className="button secondary" disabled={applying} onClick={onCancel}>Cancel</button><button className="button secondary" disabled={!canApply || applying} onClick={() => void submit(false)}>{applying ? 'Applying…' : 'Apply to all staged'}</button><button className="button primary" disabled={!canApply || applying} onClick={() => void submit(true)}>{applying ? 'Applying…' : 'Save rule & apply'}</button></div></div></section></div>;
}
