import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { flexRender, getCoreRowModel, useReactTable, type ColumnDef } from '@tanstack/react-table';
import type { SourceColumn, StagedTransaction, CommittedTransaction } from '../../types';
import { typeChangePatch, type CategoryPools } from './categoryOptions';
import { Empty } from '../../components/common';
import { EditableDropdown } from '../../components/EditableDropdown';
import { normalizeTypedAmount } from './amountInput';
import { formatDate } from '../../dateFormat';

type NoteEditor = { index: number; value: string };
type TransactionRow = StagedTransaction;

export interface TransactionTableSelection {
  /** Original queue indexes, aligned with the rows displayed in the table. */
  rowKeys: number[];
  selected: ReadonlySet<number>;
  onToggle: (key: number, checked: boolean) => void;
  onToggleAll: (keys: number[], checked: boolean) => void;
}

function isInteractiveTarget(target: EventTarget | null): boolean {
  return target instanceof Element && !!target.closest('input, select, textarea, button, a, summary, [role="button"], [role="dialog"]');
}

function TooltipButton({ label, className, estimatedHeight, children, content }: {
  label: string;
  className: string;
  estimatedHeight: number;
  children: ReactNode;
  content: ReactNode;
}) {
  const id = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const closeTimer = useRef<number | undefined>(undefined);
  const [visible, setVisible] = useState(false);
  const [position, setPosition] = useState({ left: 0, top: 0 });

  const updatePosition = () => {
    const rect = buttonRef.current?.getBoundingClientRect();
    if (!rect) return;
    const width = Math.min(280, window.innerWidth - 16);
    const height = Math.min(280, estimatedHeight);
    setPosition({
      left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)),
      top: rect.bottom + height + 8 <= window.innerHeight
        ? rect.bottom + 4
        : Math.max(8, rect.top - height - 4),
    });
  };
  const cancelClose = () => {
    window.clearTimeout(closeTimer.current);
  };
  const show = () => {
    cancelClose();
    updatePosition();
    setVisible(true);
  };
  const scheduleClose = () => {
    cancelClose();
    closeTimer.current = window.setTimeout(() => setVisible(false), 120);
  };

  useEffect(() => () => cancelClose(), []);
  useEffect(() => {
    if (!visible) return;
    const reposition = () => updatePosition();
    document.addEventListener('scroll', reposition, true);
    window.addEventListener('resize', reposition);
    return () => {
      document.removeEventListener('scroll', reposition, true);
      window.removeEventListener('resize', reposition);
    };
  }, [visible, estimatedHeight]);

  return <>
    <button
      ref={buttonRef}
      type="button"
      className={className}
      aria-label={label}
      aria-describedby={visible ? id : undefined}
      onMouseEnter={show}
      onMouseLeave={scheduleClose}
      onFocus={show}
      onBlur={scheduleClose}
    >{children}</button>
    {visible && createPortal(
      <div
        id={id}
        role="tooltip"
        className="source-details-tooltip"
        style={{ left: position.left, top: position.top }}
        onMouseEnter={cancelClose}
        onMouseLeave={scheduleClose}
      >{content}</div>,
      document.body,
    )}
  </>;
}

function SourceDetailsButton({ profile, details }: { profile: string; details: SourceColumn[] }) {
  return <TooltipButton
    label="Show original CSV details"
    className="source-details-button"
    estimatedHeight={(details.length + 1) * 27 + 18}
    content={<dl>
      <div><dt>Bank profile</dt><dd>{profile}</dd></div>
      {details.map((column, index) => <div key={`${column.name}-${index}`}>
        <dt>{column.name}</dt><dd>{column.value}</dd>
      </div>)}
    </dl>}
  >i</TooltipButton>;
}

function OppositePairButton({ pair }: { pair: CommittedTransaction }) {
  return <TooltipButton
    label="Show opposite pair record"
    className="opposite-pair-button"
    estimatedHeight={180}
    content={<div className="opposite-pair-tooltip">
      <strong>Opposite pair</strong>
      <p>Marked Skip during staging. The other record at matching time was:</p>
      <dl>
        <div><dt>Date</dt><dd>{formatDate(pair.date)}</dd></div>
        <div><dt>Amount</dt><dd>{pair.amount} {pair.currency}</dd></div>
        <div><dt>Description</dt><dd>{pair.rawDescription || '(blank description)'}</dd></div>
      </dl>
    </div>}
  ><svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M3 5h9m0 0-2-2m2 2-2 2M13 11H4m0 0 2-2m-2 2 2 2" /></svg></TooltipButton>;
}

export function TransactionTable({ rows, categoryNames = { expense: [], income: [] }, onChange, onCommit, onDelete, onSplit, onMakeRule, allowSkip = false, readOnly = false, showYear = true, emptyMessage = 'No transactions to show.', selection }: {
  rows: TransactionRow[];
  categoryNames?: CategoryPools;
  onChange: (index: number, patch: Partial<CommittedTransaction>) => void;
  onCommit?: (index: number, patch?: Partial<CommittedTransaction>) => void;
  onDelete: (index: number) => void;
  onSplit?: (index: number) => void;
  onMakeRule?: (index: number) => void;
  allowSkip?: boolean;
  readOnly?: boolean;
  showYear?: boolean;
  emptyMessage?: string;
  selection?: TransactionTableSelection;
}) {
  const [noteEditor, setNoteEditor] = useState<NoteEditor | null>(null);
  const notePopoverRef = useRef<HTMLDivElement>(null);
  const columns = useMemo<ColumnDef<TransactionRow>[]>(() => [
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

  const rowKey = (index: number) => selection?.rowKeys[index] ?? index;
  const allVisibleSelected = !!selection && rows.length > 0 && rows.every((_, index) => selection.selected.has(rowKey(index)));
  const someVisibleSelected = !!selection && rows.some((_, index) => selection.selected.has(rowKey(index)));
  const toggleRow = (index: number) => {
    if (!selection) return;
    const key = rowKey(index);
    selection.onToggle(key, !selection.selected.has(key));
  };

  return <div className="table-scroll"><table className="data-table">
    <thead>{table.getHeaderGroups().map(group => <tr key={group.id}>
      {selection && <th className="row-select-cell">
        <input
          aria-label="Select all visible rows"
          type="checkbox"
          checked={allVisibleSelected}
          ref={input => { if (input) input.indeterminate = someVisibleSelected && !allVisibleSelected; }}
          onChange={event => selection.onToggleAll(rows.map((_, index) => rowKey(index)), event.target.checked)}
        />
      </th>}
      {group.headers.map(header => <th key={header.id} style={{ width: header.getSize() }}>{flexRender(header.column.columnDef.header, header.getContext())}</th>)}
      <th aria-label="Actions" style={{ width: 116 }} />
    </tr>)}</thead>
    <tbody>{table.getRowModel().rows.map(row => {
      const selectionKey = rowKey(row.index);
      const isSelected = !!selection?.selected.has(selectionKey);
      return <tr
        key={row.id}
        className={selection ? (isSelected ? 'staged-selectable staged-row-selected' : 'staged-selectable') : undefined}
        aria-selected={selection ? isSelected : undefined}
        onClick={event => {
          if (!selection || isInteractiveTarget(event.target)) return;
          toggleRow(row.index);
        }}
      >
        {selection && <td className="row-select-cell">
          <input
            aria-label={`Select row ${selectionKey + 1}`}
            type="checkbox"
            checked={isSelected}
            onClick={event => event.stopPropagation()}
            onChange={event => selection.onToggle(selectionKey, event.target.checked)}
          />
        </td>}
        {row.getVisibleCells().map(cell => {
          const index = row.index;
          const key = cell.column.id;
          const value = String(cell.getValue() ?? '');
          const field = key as keyof CommittedTransaction;
          return <td key={cell.id} className={field === 'date' ? 'transaction-date-cell' : undefined}>{field === 'date'
            ? formatDate(value, showYear)
            : field === 'rawDescription'
            ? <div className="description-cell-content">
              <input aria-label="Description" type="text" value={value} disabled={readOnly} onChange={event => onChange(index, { rawDescription: event.target.value })} onBlur={() => onCommit?.(index)} />
              {row.original.sourceProfile && <SourceDetailsButton
                profile={row.original.sourceProfile}
                details={row.original.sourceDetails ?? []}
              />}
              {row.original.oppositePair && <OppositePairButton pair={row.original.oppositePair} />}
            </div>
            : field === 'category'
            ? row.original.type === 'skip'
              ? null
              : <EditableDropdown ariaLabel="Category" value={value} options={categoryNames[row.original.type]} disabled={readOnly} onChange={category => onChange(index, { category })} onCommit={category => onCommit?.(index, { category })} />
            : field === 'type'
            ? <select value={value} disabled={readOnly} onChange={event => onChange(index, typeChangePatch(event.target.value as CommittedTransaction['type']))} onBlur={() => onCommit?.(index)}><option value="expense">Expense</option><option value="income">Income</option>{allowSkip && <option value="skip">Skip</option>}</select>
            : <input aria-label={String(cell.column.columnDef.header)} type="text" value={value} disabled={readOnly} onChange={event => onChange(index, { [field]: event.target.value })} onBlur={() => {
              const patch = field === 'amount' ? { amount: normalizeTypedAmount(value) } : undefined;
              if (patch) onChange(index, patch);
              onCommit?.(index, patch);
            }} className={field === 'amount' ? 'amount-input' : field === 'currency' ? 'narrow-input' : ''} />}</td>;
        })}
        <td className="row-actions">
          <button className={`note-icon-button ${row.original.notes ? 'has-note' : 'no-note'}`} aria-label={row.original.notes ? (readOnly ? 'View note' : 'Edit note') : 'Add note'} title={row.original.notes ? (readOnly ? 'View note' : 'Edit note') : 'Add note'} disabled={readOnly && !row.original.notes} onClick={() => openNote(row.index)}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 4.5h14v10H9l-4 3v-3H3z" /></svg>
          </button>
          {renderNoteEditor(row.index)}
          {!readOnly && onSplit && <button className="icon-button" aria-label="Split row" title="Split row" onClick={() => onSplit(row.index)}>÷</button>}
          {onMakeRule && <button className="icon-button" aria-label="Make rule from row" title="Make rule" onClick={() => onMakeRule(row.index)}>§</button>}
          {!readOnly && <button className="icon-button danger" aria-label="Delete row" title="Delete row" onClick={() => onDelete(row.index)}>×</button>}
        </td>
      </tr>;
    })}</tbody>
  </table></div>;
}
