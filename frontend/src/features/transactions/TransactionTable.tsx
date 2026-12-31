import { useEffect, useMemo, useRef, useState } from 'react';
import { flexRender, getCoreRowModel, useReactTable, type ColumnDef } from '@tanstack/react-table';
import type { Transaction } from '../../types';
import { typeChangePatch, type CategoryPools } from './categoryOptions';
import { Empty } from '../../components/common';
import { EditableDropdown } from '../../components/EditableDropdown';
import { normalizeTypedAmount } from './amountInput';
import { formatDate } from '../../dateFormat';

type NoteEditor = { index: number; value: string };

export function TransactionTable({ rows, categoryNames = { expense: [], income: [] }, onChange, onCommit, onDelete, onSplit, onMakeRule, allowSkip = false, readOnly = false, showYear = true, emptyMessage = 'No transactions to show.' }: {
  rows: Transaction[];
  categoryNames?: CategoryPools;
  onChange: (index: number, patch: Partial<Transaction>) => void;
  onCommit?: (index: number, patch?: Partial<Transaction>) => void;
  onDelete: (index: number) => void;
  onSplit?: (index: number) => void;
  onMakeRule?: (index: number) => void;
  allowSkip?: boolean;
  readOnly?: boolean;
  showYear?: boolean;
  emptyMessage?: string;
}) {
  const [noteEditor, setNoteEditor] = useState<NoteEditor | null>(null);
  const notePopoverRef = useRef<HTMLDivElement>(null);
  const columns = useMemo<ColumnDef<Transaction>[]>(() => [
    { accessorKey: 'date', header: 'Date', size: showYear ? 140 : 120 },
    { accessorKey: 'rawDescription', header: 'Description', size: 420 },
    { accessorKey: 'amount', header: 'Amount', size: 90 },
    { accessorKey: 'currency', header: 'CUR.', size: 66 },
    { accessorKey: 'type', header: 'Type', size: 100 },
    { accessorKey: 'category', header: 'Category', size: 150 },
  ], [showYear]);
  const table = useReactTable({ data: rows, columns, getCoreRowModel: getCoreRowModel() });
  const openNote = (index: number) => {
    setNoteEditor({ index, value: rows[index].notes });
  };
  const closeNote = () => {
    if (!noteEditor) return;
    if (!readOnly) onCommit?.(noteEditor.index, { notes: noteEditor.value });
    setNoteEditor(null);
  };
  useEffect(() => {
    if (!noteEditor) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && notePopoverRef.current?.contains(event.target)) return;
      closeNote();
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [noteEditor, readOnly, onCommit]);
  if (!rows.length) return <Empty>{emptyMessage}</Empty>;

  const renderNoteEditor = (index: number) => {
    if (noteEditor?.index !== index) return null;
    return <div className="note-popover" role="dialog" aria-label="Transaction note" ref={notePopoverRef}>
      <div className="note-popover-heading"><strong>Note</strong></div>
      <textarea autoFocus aria-label="Notes" value={noteEditor.value} readOnly={readOnly} placeholder="Add a note…" onChange={event => {
        const value = event.target.value;
        setNoteEditor({ ...noteEditor, value });
        onChange(index, { notes: value });
      }} onKeyDown={event => { if (event.key === 'Escape') closeNote(); }} />
    </div>;
  };

  return <div className="table-scroll"><table className="data-table"><thead>{table.getHeaderGroups().map(group => <tr key={group.id}>{group.headers.map(header => <th key={header.id} style={{ width: header.getSize() }}>{flexRender(header.column.columnDef.header, header.getContext())}</th>)}<th aria-label="Actions" style={{ width: 116 }} /></tr>)}</thead><tbody>{table.getRowModel().rows.map(row => <tr key={row.id}>{row.getVisibleCells().map(cell => {
    const index = row.index;
    const key = cell.column.id;
    const value = String(cell.getValue() ?? '');
    const field = key as keyof Transaction;
    return <td key={cell.id} className={field === 'date' ? 'transaction-date-cell' : undefined}>{field === 'date'
      ? formatDate(value, showYear)
      : field === 'category'
      ? row.original.type === 'skip'
        ? null
        : <EditableDropdown ariaLabel="Category" value={value} options={categoryNames[row.original.type]} disabled={readOnly} onChange={category => onChange(index, { category })} onCommit={category => onCommit?.(index, { category })} />
      : field === 'type'
      ? <select value={value} disabled={readOnly} onChange={event => onChange(index, typeChangePatch(event.target.value as Transaction['type']))} onBlur={() => onCommit?.(index)}><option value="expense">Expense</option><option value="income">Income</option>{allowSkip && <option value="skip">Skip</option>}</select>
      : <input aria-label={String(cell.column.columnDef.header)} type="text" value={value} disabled={readOnly} onChange={event => onChange(index, { [field]: event.target.value })} onBlur={() => {
        const patch = field === 'amount' ? { amount: normalizeTypedAmount(value) } : undefined;
        if (patch) onChange(index, patch);
        onCommit?.(index, patch);
      }} className={field === 'amount' ? 'amount-input' : field === 'currency' ? 'narrow-input' : ''} />}</td>;
  })}<td className="row-actions">
    <button className={`note-icon-button ${row.original.notes ? 'has-note' : 'no-note'}`} aria-label={row.original.notes ? (readOnly ? 'View note' : 'Edit note') : 'Add note'} title={row.original.notes ? (readOnly ? 'View note' : 'Edit note') : 'Add note'} disabled={readOnly && !row.original.notes} onClick={() => openNote(row.index)}>
      <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 4.5h14v10H9l-4 3v-3H3z" /></svg>
    </button>
    {renderNoteEditor(row.index)}
    {!readOnly && onSplit && <button className="icon-button" aria-label="Split row" title="Split row" onClick={() => onSplit(row.index)}>÷</button>}
    {onMakeRule && <button className="icon-button" aria-label="Make rule from row" title="Make rule" onClick={() => onMakeRule(row.index)}>§</button>}
    {!readOnly && <button className="icon-button danger" aria-label="Delete row" title="Delete row" onClick={() => onDelete(row.index)}>×</button>}
  </td></tr>)}</tbody></table></div>;
}
