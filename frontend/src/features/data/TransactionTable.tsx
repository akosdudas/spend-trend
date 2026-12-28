import { useMemo } from 'react';
import { flexRender, getCoreRowModel, useReactTable, type ColumnDef } from '@tanstack/react-table';
import type { Transaction } from '../../types';
import { Empty } from '../../components/common';

export function TransactionTable({ rows, onChange, onCommit, onDelete, onSplit, onMakeRule, allowSkip = false, readOnly = false }: {
  rows: Transaction[];
  onChange: (index: number, patch: Partial<Transaction>) => void;
  onCommit?: () => void;
  onDelete: (index: number) => void;
  onSplit?: (index: number) => void;
  onMakeRule?: (index: number) => void;
  allowSkip?: boolean;
  readOnly?: boolean;
}) {
  const columns = useMemo<ColumnDef<Transaction>[]>(() => [
    { accessorKey: 'date', header: 'Date', size: 120 },
    { accessorKey: 'rawDescription', header: 'Description', size: 210 },
    { accessorKey: 'amount', header: 'Amount', size: 120 },
    { accessorKey: 'currency', header: 'Currency', size: 80 },
    { accessorKey: 'type', header: 'Type', size: 100 },
    { accessorKey: 'category', header: 'Category', size: 150 },
    { accessorKey: 'notes', header: 'Notes', size: 140 },
  ], []);
  const table = useReactTable({ data: rows, columns, getCoreRowModel: getCoreRowModel() });
  if (!rows.length) return <Empty>No transactions to show.</Empty>;

  return <div className="table-scroll"><table className="data-table"><thead>{table.getHeaderGroups().map(group => <tr key={group.id}>{group.headers.map(header => <th key={header.id}>{flexRender(header.column.columnDef.header, header.getContext())}</th>)}<th aria-label="Actions" /></tr>)}</thead><tbody>{table.getRowModel().rows.map(row => <tr key={row.id}>{row.getVisibleCells().map(cell => {
    const index = row.index;
    const key = cell.column.id as keyof Transaction;
    const value = String(cell.getValue() ?? '');
    return <td key={cell.id}>{key === 'type'
      ? <select value={value} disabled={readOnly} onChange={event => onChange(index, { type: event.target.value as Transaction['type'] })} onBlur={onCommit}><option value="expense">Expense</option><option value="income">Income</option>{allowSkip && <option value="skip">Skip</option>}</select>
      : <input aria-label={String(cell.column.columnDef.header)} type={key === 'date' ? 'date' : 'text'} value={value} disabled={readOnly} onChange={event => onChange(index, { [key]: event.target.value })} onBlur={onCommit} className={key === 'amount' ? 'amount-input' : ''} />}</td>;
  })}<td className="row-actions">{!readOnly && onSplit && <button className="icon-button" aria-label="Split row" title="Split row" onClick={() => onSplit(row.index)}>÷</button>}{onMakeRule && <button className="icon-button" aria-label="Make rule from row" title="Make rule" onClick={() => onMakeRule(row.index)}>⌘</button>}{!readOnly && <button className="icon-button danger" aria-label="Delete row" onClick={() => onDelete(row.index)}>×</button>}</td></tr>)}</tbody></table></div>;
}
