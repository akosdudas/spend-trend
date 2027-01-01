import { useEffect, useMemo, useState } from 'react';
import type { BulkConversionPreview, BulkEditOperation, CommittedTransaction, SplitPreview } from '../../types';
import { LongDateInput } from '../../components/LongDateInput';
import { sortAlphabetically } from '../../utils/sortAlphabetically';
import { formatDate } from '../../dateFormat';
import type { TransactionFilters } from './transactionFilters';
import { buildBulkEditOperation, bulkCandidateIndexes, candidateRowClass, currencyChoices, seedBulkEditFilters, selectionForCandidates, toggleSelection, type BulkEditMode } from './bulkEditModel';

export function BulkEditDialog({
  rows,
  year,
  initialFilters,
  categories,
  defaultTargetCurrency,
  previewConversion,
  previewSplitAmount,
  onApply,
  onCancel,
}: {
  rows: CommittedTransaction[];
  year: number | null;
  initialFilters: TransactionFilters;
  categories: Record<'income' | 'expense', string[]>;
  defaultTargetCurrency: string;
  previewConversion: (rows: CommittedTransaction[], sourceCurrency: string, targetCurrency: string, rate: string, direction: 'multiply' | 'divide', keepOriginalInNotes: boolean) => Promise<BulkConversionPreview[]>;
  previewSplitAmount: (originalAmount: string, splitAmount: string) => Promise<SplitPreview>;
  onApply: (indexes: number[], operation: BulkEditOperation) => Promise<boolean>;
  onCancel: () => void;
}) {
  const [mode, setMode] = useState<BulkEditMode>('assign');
  const [filters, setFilters] = useState<TransactionFilters>(() => seedBulkEditFilters(initialFilters));
  const [targetType, setTargetType] = useState<'expense' | 'income'>(
    initialFilters.type === 'expense' || initialFilters.type === 'income' ? initialFilters.type : 'expense',
  );
  const [category, setCategory] = useState('');
  const [creatingCategory, setCreatingCategory] = useState(false);
  const [sourceCurrency, setSourceCurrency] = useState('');
  const [targetCurrency, setTargetCurrency] = useState(defaultTargetCurrency || 'EUR');
  const [rate, setRate] = useState('');
  const [direction, setDirection] = useState<'multiply' | 'divide'>('multiply');
  const [keepOriginalInNotes, setKeepOriginalInNotes] = useState(true);
  const [splitAmount, setSplitAmount] = useState('');
  const [selected, setSelected] = useState<Set<number>>(() => new Set());
  const [preview, setPreview] = useState<BulkConversionPreview[] | null>(null);
  const [previewError, setPreviewError] = useState('');
  const [previewing, setPreviewing] = useState(false);
  const [splitPreviews, setSplitPreviews] = useState<Record<number, SplitPreview>>({});
  const [resolvedSplitRequestKey, setResolvedSplitRequestKey] = useState('');
  const [splitPreviewError, setSplitPreviewError] = useState('');
  const [splitPreviewing, setSplitPreviewing] = useState(false);
  const [saving, setSaving] = useState(false);

  const currencies = useMemo(() => currencyChoices(rows, filters), [rows, filters]);
  useEffect(() => {
    if (!currencies.length) {
      setSourceCurrency('');
      return;
    }
    if (!currencies.includes(sourceCurrency)) {
      const preferred = currencies.find(currency => currency !== defaultTargetCurrency.trim()) ?? currencies[0];
      setSourceCurrency(preferred);
    }
  }, [currencies.join('\u0000'), sourceCurrency, defaultTargetCurrency]);
  useEffect(() => {
    if (sourceCurrency && targetCurrency.trim() === sourceCurrency) {
      setTargetCurrency(currencies.find(currency => currency !== sourceCurrency) ?? (sourceCurrency === 'EUR' ? 'USD' : 'EUR'));
    }
  }, [sourceCurrency, targetCurrency, currencies.join('\u0000')]);

  const candidates = useMemo(() => bulkCandidateIndexes(rows, filters, mode, targetType, sourceCurrency), [rows, filters, mode, targetType, sourceCurrency]);
  const selectionKey = `${mode}:${candidates.join(',')}`;
  useEffect(() => {
    setSelected(new Set(candidates));
  }, [selectionKey]);
  const checkedIndexes = useMemo(() => candidates.filter(index => selected.has(index)), [candidates, selected]);
  const checkedCount = checkedIndexes.length;
  const allChecked = candidates.length > 0 && checkedCount === candidates.length;
  const categoryNames = sortAlphabetically([...new Set([...categories.expense, ...categories.income, ...rows.map(row => row.category).filter(Boolean)])]);
  const categoryOptions = mode === 'split' ? categoryNames : sortAlphabetically(categories[targetType]);
  const previewRows = candidates.map(index => rows[index]);
  const splitRequestKey = JSON.stringify([
    checkedIndexes,
    splitAmount,
    checkedIndexes.map(index => rows[index].amount),
  ]);

  useEffect(() => {
    let current = true;
    setPreview(null);
    setPreviewError('');
    if (mode !== 'convert' || candidates.length === 0 || !sourceCurrency || !rate.trim()) {
      setPreviewing(false);
      return () => { current = false; };
    }
    setPreviewing(true);
    void previewConversion(previewRows, sourceCurrency, targetCurrency, rate, direction, keepOriginalInNotes)
      .then(result => { if (current) setPreview(result); })
      .catch(cause => { if (current) setPreviewError(cause instanceof Error ? cause.message : String(cause)); })
      .finally(() => { if (current) setPreviewing(false); });
    return () => { current = false; };
  }, [mode, selectionKey, sourceCurrency, targetCurrency, rate, direction, keepOriginalInNotes, previewConversion]);

  useEffect(() => {
    let current = true;
    setSplitPreviews({});
    setResolvedSplitRequestKey('');
    setSplitPreviewError('');
    if (mode !== 'split' || checkedIndexes.length === 0 || !splitAmount.trim()) {
      setSplitPreviewing(false);
      return () => { current = false; };
    }
    setSplitPreviewing(true);
    void Promise.all(checkedIndexes.map(index =>
      previewSplitAmount(rows[index].amount, splitAmount)
        .then(result => [index, result] as const)
        .catch(cause => {
          const message = cause instanceof Error ? cause.message : String(cause);
          throw new Error(`Row ${index + 1}: ${message}`);
        })
    )).then(entries => {
      if (!current) return;
      const next: Record<number, SplitPreview> = {};
      for (const [index, result] of entries) next[index] = result;
      setSplitPreviews(next);
      setResolvedSplitRequestKey(splitRequestKey);
    }).catch(cause => {
      if (current) setSplitPreviewError(cause instanceof Error ? cause.message : String(cause));
    }).finally(() => {
      if (current) setSplitPreviewing(false);
    });
    return () => { current = false; };
  }, [mode, splitRequestKey, previewSplitAmount]);

  const valid = (mode !== 'assign' && mode !== 'split') || category.trim() !== '';
  const conversionValid = mode !== 'convert' || (preview !== null && !previewing && !previewError);
  const splitValid = mode !== 'split' || (
    splitAmount.trim() !== '' && !splitPreviewing && !splitPreviewError
    && resolvedSplitRequestKey === splitRequestKey
    && checkedIndexes.every(index => splitPreviews[index] !== undefined)
  );
  const canApply = checkedCount > 0 && valid && conversionValid && splitValid && !saving;
  const operation: BulkEditOperation = buildBulkEditOperation(mode, targetType, category, sourceCurrency, targetCurrency, rate, direction, keepOriginalInNotes, splitAmount);
  const applyLabel = mode === 'assign' ? `Assign to ${checkedCount} rows`
    : mode === 'convert' ? `Convert ${checkedCount} rows`
      : mode === 'split' ? `Split ${checkedCount} rows` : `Delete ${checkedCount} rows`;

  const submit = async () => {
    if (!canApply) return;
    setSaving(true);
    try {
      if (await onApply([...selected].filter(index => candidates.includes(index)).sort((a, b) => a - b), operation)) onCancel();
    } finally {
      setSaving(false);
    }
  };

  return <div className="modal-backdrop bulk-edit-backdrop" role="presentation"><section className="panel modal-panel wide transaction-dialog bulk-edit-dialog" role="dialog" aria-modal="true" aria-labelledby="bulk-edit-title">
    <h2 id="bulk-edit-title">Bulk edit</h2>
    <p>Filter rows, preview the change, and uncheck any exceptions before applying.</p>

    <div className="bulk-edit-filters" role="group" aria-label="Filter bulk edit candidates">
      <label className="transaction-search">Search<input type="search" value={filters.search} onChange={event => setFilters(current => ({ ...current, search: event.target.value }))} placeholder="Description, notes, amount…" /></label>
      <label>From date<LongDateInput ariaLabel="Bulk edit from date" value={filters.fromDate} onChange={fromDate => setFilters(current => ({ ...current, fromDate }))} min={year ? `${year}-01-01` : undefined} max={year ? `${year}-12-31` : undefined} shortMonth /></label>
      <label>To date<LongDateInput ariaLabel="Bulk edit to date" value={filters.toDate} onChange={toDate => setFilters(current => ({ ...current, toDate }))} min={year ? `${year}-01-01` : undefined} max={year ? `${year}-12-31` : undefined} shortMonth /></label>
      <label>Type<select value={filters.type} onChange={event => setFilters(current => ({ ...current, type: event.target.value as TransactionFilters['type'] }))}><option value="all">All types</option><option value="expense">Expense</option><option value="income">Income</option><option value="skip">Skip</option></select></label>
      <label>Category<select value={filters.category} onChange={event => setFilters(current => ({ ...current, category: event.target.value }))}><option value="all">All categories</option>{categoryNames.map(name => <option key={name} value={name}>{name}</option>)}</select></label>
      <label className="attention-filter"><input type="checkbox" checked={filters.uncategorizedOnly} onChange={event => setFilters(current => ({ ...current, uncategorizedOnly: event.target.checked }))} />Uncategorized</label>
    </div>

    <div className="bulk-edit-modes" role="tablist" aria-label="Bulk edit operation">
      <button role="tab" aria-selected={mode === 'assign'} className={`button ${mode === 'assign' ? 'primary' : 'secondary'}`} onClick={() => setMode('assign')}>Assign category</button>
      <button role="tab" aria-selected={mode === 'split'} className={`button ${mode === 'split' ? 'primary' : 'secondary'}`} onClick={() => setMode('split')}>Split rows</button>
      <button role="tab" aria-selected={mode === 'convert'} className={`button ${mode === 'convert' ? 'primary' : 'secondary'}`} onClick={() => setMode('convert')}>Convert currency</button>
      <button role="tab" aria-selected={mode === 'delete'} className={`button ${mode === 'delete' ? 'primary' : 'secondary'}`} onClick={() => setMode('delete')}>Delete rows</button>
    </div>

    {(mode === 'assign' || mode === 'split') && <div className="bulk-edit-controls">
      {mode === 'assign' && <label>Category pool<select value={targetType} onChange={event => setTargetType(event.target.value as 'expense' | 'income')}><option value="expense">Expense</option><option value="income">Income</option></select></label>}
      {mode === 'split' && <label>Amount to split off<input aria-label="Amount to split off" inputMode="decimal" value={splitAmount} onChange={event => setSplitAmount(event.target.value)} placeholder="e.g. 25.00" /></label>}
      <label>{mode === 'split' ? 'Split-off category' : 'Target category'}<select aria-label={mode === 'split' ? 'Split-off category' : 'Target category'} className="category-select" value={creatingCategory ? '__new__' : category} onChange={event => {
        const value = event.target.value;
        setCreatingCategory(value === '__new__');
        setCategory(value === '__new__' ? '' : value);
      }}><option value="">Select a category…</option>{categoryOptions.map(name => <option key={name} value={name}>{name}</option>)}<option value="__new__">New category…</option></select>
      {creatingCategory && <input aria-label="New category" autoFocus value={category} onChange={event => setCategory(event.target.value)} placeholder="Type a new category" />}</label>
    </div>}
    {mode === 'split' && <p className="muted bulk-split-help">Move the same positive amount from each checked row. Both rows keep the source row's income/expense type; the remainder keeps its category and notes, and each split-off row starts with blank notes.</p>}

    {mode === 'convert' && <div className="bulk-edit-controls bulk-conversion-controls">
      <label>Source currency<select aria-label="Source currency" value={sourceCurrency} onChange={event => setSourceCurrency(event.target.value)}><option value="">Choose currency</option>{currencies.map(currency => <option key={currency} value={currency}>{currency}</option>)}</select></label>
      <label>Target currency<input aria-label="Target currency" value={targetCurrency} onChange={event => setTargetCurrency(event.target.value)} /></label>
      <label>Rate<input aria-label="Rate" inputMode="decimal" value={rate} onChange={event => setRate(event.target.value)} placeholder="e.g. 0,92" /></label>
      <label>Direction<select aria-label="Direction" value={direction} onChange={event => setDirection(event.target.value as 'multiply' | 'divide')}><option value="multiply">1 {sourceCurrency || 'source'} = rate {targetCurrency || 'target'}</option><option value="divide">1 {targetCurrency || 'target'} = rate {sourceCurrency || 'source'}</option></select></label>
      <label className="bulk-keep-notes"><input type="checkbox" checked={keepOriginalInNotes} onChange={event => setKeepOriginalInNotes(event.target.checked)} />Keep original amount in notes</label>
    </div>}

    {mode === 'convert' && previewError && <p className="field-error" role="alert">{previewError}</p>}
    {mode === 'convert' && previewing && <p className="muted" aria-live="polite">Calculating conversion preview…</p>}
    {mode === 'split' && splitPreviewError && <p className="field-error" role="alert">{splitPreviewError}</p>}
    {mode === 'split' && splitPreviewing && <p className="muted" aria-live="polite">Calculating split preview…</p>}

    <div className="bulk-edit-table-wrap">
      <table className="bulk-edit-table">
        <thead><tr>
          <th><input aria-label={allChecked ? 'Clear all rows' : 'Select all rows'} type="checkbox" checked={allChecked} disabled={!candidates.length} onChange={event => setSelected(selectionForCandidates(candidates, event.target.checked))} /></th>
          <th>Date</th><th>Description</th><th>{mode === 'convert' ? 'Current → converted' : mode === 'split' ? 'Original amount' : 'Amount + currency'}</th>
          {mode === 'assign' ? <th>Current → target category</th>
            : mode === 'split' ? <th>Remainder + split-off</th>
              : mode === 'delete' ? <><th>Type</th><th>Category</th></> : <th>Resulting notes</th>}
        </tr></thead>
        <tbody>{candidates.map((index, candidateIndex) => {
          const row = rows[index];
          const converted = preview?.[candidateIndex];
          const splitPreview = splitPreviews[index];
          return <tr key={index} className={candidateRowClass(selected, index)}>
            <td><input aria-label={`Select row ${index + 1}`} type="checkbox" checked={selected.has(index)} onChange={event => setSelected(current => toggleSelection(current, index, event.target.checked))} /></td>
            <td>{formatDate(row.date, year === null)}</td>
            <td>{row.rawDescription || 'Manual transaction'}</td>
            <td>{mode === 'convert' ? <>{row.amount} {row.currency} → {converted ? `${converted.amount} ${converted.currency}` : '—'}</> : `${row.amount} ${row.currency}`}</td>
            {mode === 'assign' ? <td>{row.category.trim() || 'Uncategorized'} → {category.trim() || 'Target category'}</td>
              : mode === 'split' ? <td className="bulk-split-preview">{splitPreview ? <>
                <span>Remainder: {splitPreview.remainingAmount} {row.currency} · {row.category.trim() || 'Uncategorized'}</span>
                <span>Split off: {splitPreview.splitAmount} {row.currency} · {category.trim() || 'Target category'}</span>
              </> : '—'}</td>
                : mode === 'delete' ? <><td>{row.type}</td><td>{row.category.trim() || 'Uncategorized'}</td></>
                  : <td className="bulk-note-preview">{converted?.notes.trim() ? converted.notes : 'No note'}</td>}
          </tr>;
        })}</tbody>
      </table>
      {candidates.length === 0 && <p className="muted bulk-empty">No rows match the selected filters and operation.</p>}
    </div>
    <div className="bulk-edit-footer">
      <span>{checkedCount} of {candidates.length} matching rows selected</span>
      <div className="inline-actions"><button className="button secondary" disabled={saving} onClick={onCancel}>Cancel</button><button className="button primary" disabled={!canApply} onClick={() => void submit()}>{saving ? 'Applying…' : applyLabel}</button></div>
    </div>
  </section></div>;
}
