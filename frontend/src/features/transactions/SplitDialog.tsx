import { useEffect, useState } from 'react';
import type { SplitPreview, CommittedTransaction } from '../../types';
import { formatDate } from '../../dateFormat';
import { EditableDropdown } from '../../components/EditableDropdown';

export function SplitDialog({ transaction, categories, previewAmount, onCancel, onSave }: {
  transaction: CommittedTransaction;
  categories: string[];
  previewAmount: (originalAmount: string, splitAmount: string) => Promise<SplitPreview>;
  onCancel: () => void;
  onSave: (amount: string, category: string) => void;
}) {
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState('');
  const [preview, setPreview] = useState<SplitPreview | null>(null);
  const [previewError, setPreviewError] = useState('');

  useEffect(() => {
    let current = true;
    setPreview(null);
    if (!amount.trim()) {
      setPreviewError('');
      return () => { current = false; };
    }
    setPreviewError('');
    void previewAmount(transaction.amount, amount).then(result => {
      if (current) setPreview(result);
    }).catch(cause => {
      if (current) setPreviewError(cause instanceof Error ? cause.message : String(cause));
    });
    return () => { current = false; };
  }, [amount, previewAmount, transaction.amount]);

  const canSave = preview !== null && category.trim() !== '';
  return <div className="modal-backdrop" role="presentation"><section className="panel modal-panel wide transaction-dialog" role="dialog" aria-modal="true" aria-labelledby="split-title">
    <h2 id="split-title">Split transaction</h2>
    <p>Move part of this transaction to another category. Enter a positive amount; comma and period decimal separators are accepted. Both rows keep the original date, merchant, currency, and type.</p>
    <label>Amount to split off<input autoFocus inputMode="decimal" value={amount} onChange={event => setAmount(event.target.value)} placeholder="e.g. 25.00" /></label>
    <label>Split-off category<EditableDropdown ariaLabel="Split-off category" value={category} options={categories} placeholder="Select or type a category" onChange={setCategory} /></label>
    <div className="split-preview" aria-live="polite">
      <article><small>Remains in {transaction.category || 'uncategorized'}</small><strong>{preview?.remainingAmount ?? '—'} {transaction.currency}</strong><span>{formatDate(transaction.date, false)} · {transaction.rawDescription || 'Manual transaction'}</span></article>
      <article><small>Moves to {category.trim() || 'new category'}</small><strong>{preview?.splitAmount ?? '—'} {transaction.currency}</strong><span>{formatDate(transaction.date, false)} · {transaction.rawDescription || 'Manual transaction'}</span></article>
    </div>
    {previewError && <p className="field-error" role="alert">{previewError}</p>}
    <div className="form-footer"><button className="button secondary" onClick={onCancel}>Cancel</button><button className="button primary" disabled={!canSave} onClick={() => onSave(amount, category)}>Replace with two rows</button></div>
  </section></div>;
}
