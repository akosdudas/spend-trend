import { useState } from 'react';
import type { CommittedTransaction } from '../../types';
import { normalizeTypedAmount } from './amountInput';
import { LongDateInput } from '../../components/LongDateInput';
import { EditableDropdown } from '../../components/EditableDropdown';
import { typeChangePatch } from './categoryOptions';

function blankTransaction(year: number): CommittedTransaction {
  const today = new Date().toISOString().slice(0, 10);
  return {
    date: today.startsWith(`${year}-`) ? today : `${year}-01-01`,
    amount: '',
    currency: 'EUR',
    type: 'expense',
    rawDescription: '',
    category: '',
    notes: '',
  };
}

export function ManualEntryDialog({ year, categories, onCancel, onSave }: {
  year: number;
  categories: Record<'income' | 'expense', string[]>;
  onCancel: () => void;
  onSave: (transaction: CommittedTransaction) => void;
}) {
  const [transaction, setTransaction] = useState(() => blankTransaction(year));
  const update = (patch: Partial<CommittedTransaction>) => setTransaction(current => ({ ...current, ...patch }));
  const dateStart = `${year}-01-01`;
  const dateEnd = `${year}-12-31`;
  const valid = transaction.date >= dateStart && transaction.date <= dateEnd
    && transaction.amount.trim() !== '' && transaction.currency.trim() !== '';

  return <div className="modal-backdrop" role="presentation"><section className="panel modal-panel wide transaction-dialog" role="dialog" aria-modal="true" aria-labelledby="manual-entry-title">
    <h2 id="manual-entry-title">Add transaction</h2>
    <p>Create a new transaction in {year}. The date must be in the selected year. Amounts accept a comma or period as the decimal separator.</p>
    <div className="transaction-entry-grid">
      <label>Date<LongDateInput autoFocus min={dateStart} max={dateEnd} value={transaction.date} onChange={date => update({ date })} /></label>
      <label>Amount<input inputMode="decimal" value={transaction.amount} onChange={event => update({ amount: event.target.value })} placeholder="e.g. -25,00 or -25.00" /></label>
      <label>Currency<input value={transaction.currency} onChange={event => update({ currency: event.target.value })} /></label>
      <label>Type<select value={transaction.type} onChange={event => update(typeChangePatch(event.target.value as 'income' | 'expense'))}><option value="expense">Expense</option><option value="income">Income</option></select></label>
      <label>Description<input value={transaction.rawDescription} onChange={event => update({ rawDescription: event.target.value })} /></label>
      <label>Category<EditableDropdown ariaLabel="Category" value={transaction.category} options={categories[transaction.type as 'income' | 'expense']} placeholder="Select or type a category" onChange={category => update({ category })} /></label>
      <label className="entry-notes">Notes<textarea value={transaction.notes} onChange={event => update({ notes: event.target.value })} rows={3} /></label>
    </div>
    <div className="form-footer"><button className="button secondary" onClick={onCancel}>Cancel</button><button className="button primary" disabled={!valid} onClick={() => onSave({ ...transaction, amount: normalizeTypedAmount(transaction.amount) })}>Add transaction</button></div>
  </section></div>;
}
