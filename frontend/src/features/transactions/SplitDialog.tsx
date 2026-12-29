import { useState } from 'react';

export function SplitDialog({ onCancel, onSave }: {
  onCancel: () => void;
  onSave: (amount: string, category: string) => void;
}) {
  const [amount, setAmount] = useState('0');
  const [category, setCategory] = useState('');
  return <div className="modal-backdrop" role="presentation"><section className="panel modal-panel" role="dialog" aria-modal="true" aria-labelledby="split-title"><h2 id="split-title">Split transaction</h2><p>Reduce the original amount and add a separate row on the same date and currency.</p><label>Split amount<input value={amount} onChange={event => setAmount(event.target.value)} /></label><label>Split category<input value={category} onChange={event => setCategory(event.target.value)} /></label><div className="form-footer"><button className="button secondary" onClick={onCancel}>Cancel</button><button className="button primary" onClick={() => onSave(amount, category)}>Save split</button></div></section></div>;
}
