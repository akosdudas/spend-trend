import { useMemo } from 'react';
import { flexRender, getCoreRowModel, useReactTable, type ColumnDef } from '@tanstack/react-table';
import type { Transaction } from '../../types';
import { Empty } from '../../components/common';
import { normalizeTypedAmount } from './amountInput';

export function TransactionTable({ rows, categoryNames = [], onChange, onCommit, onDelete, onSplit, onMakeRule, allowSkip = false, readOnly = false, emptyMessage = 'No transactions to show.' }: {
  rows: Transaction[];
  categoryNames?: string[];
  onChange: (index: number, patch: Partial<Transaction>) => void;
  onCommit?: (index: number, patch?: Partial<Transaction>) => void;
  onDelete: (index: number) => void;
  onSplit?: (index: number) => void;
  onMakeRule?: (index: number) => void;
  allowSkip?: boolean;
  readOnly?: boolean;
  emptyMessage?: string;
}) {
  const columns = useMemo<ColumnDef<Transaction>[]>(() => [
    { accessorKey: 'date', header: 'Date', size: 120 },
    { accessorKey: 'rawDescription', header: 'Description', size: 420 },
    { accessorKey: 'amount', header: 'Amount', size: 90 },
    { accessorKey: 'currency', header: 'Currency', size: 66 },
    { accessorKey: 'type', header: 'Type', size: 100 },
    { accessorKey: 'category', header: 'Category', size: 150 },
    { accessorKey: 'notes', header: 'Notes', size: 140 },
  ], []);
  const table = useReactTable({ data: rows, columns, getCoreRowModel: getCoreRowModel() });
  if (!rows.length) return <Empty>{emptyMessage}</Empty>;

  return <div className="table-scroll"><datalist id="category-options">{categoryNames.map(name => <option key={name} value={name} />)}</datalist><table className="data-table"><thead>{table.getHeaderGroups().map(group => <tr key={group.id}>{group.headers.map(header => <th key={header.id} style={{ width: header.getSize() }}>{flexRender(header.column.columnDef.header, header.getContext())}</th>)}<th aria-label="Actions" /></tr>)}</thead><tbody>{table.getRowModel().rows.map(row => <tr key={row.id}>{row.getVisibleCells().map(cell => {
    const index = row.index;
    const key = cell.column.id;
    const value = String(cell.getValue() ?? '');
    const field = key as keyof Transaction;
    return <td key={cell.id}>{field === 'type'
      ? <select value={value} disabled={readOnly} onChange={event => onChange(index, { type: event.target.value as Transaction['type'] })} onBlur={() => onCommit?.(index)}><option value="expense">Expense</option><option value="income">Income</option>{allowSkip && <option value="skip">Skip</option>}</select>
      : <input aria-label={String(cell.column.columnDef.header)} type={field === 'date' ? 'date' : 'text'} list={field === 'category' ? 'category-options' : undefined} value={value} disabled={readOnly || field === 'date'} onChange={event => onChange(index, { [field]: event.target.value })} onBlur={() => {
        const patch = field === 'amount' ? { amount: normalizeTypedAmount(value) } : undefined;
        if (patch) onChange(index, patch);
        onCommit?.(index, patch);
      }} className={field === 'amount' ? 'amount-input' : field === 'currency' ? 'narrow-input' : ''} />}</td>;
  })}<td className="row-actions">{!readOnly && onSplit && <button className="icon-button" aria-label="Split row" title="Split row" onClick={() => onSplit(row.index)}>÷</button>}{onMakeRule && <button className="icon-button" aria-label="Make rule from row" title="Make rule" onClick={() => onMakeRule(row.index)}>⌘</button>}{!readOnly && <button className="icon-button danger" aria-label="Delete row" onClick={() => onDelete(row.index)}>×</button>}</td></tr>)}</tbody></table></div>;
}
