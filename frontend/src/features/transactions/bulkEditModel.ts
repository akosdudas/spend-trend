import type { BulkEditOperation, StagedTransaction, CommittedTransaction } from '../../types';
import { filterTransactionIndexes, type TransactionFilters } from './transactionFilters.ts';

export type BulkEditMode = 'assign' | 'convert' | 'split' | 'delete';

export function buildBulkEditOperation(
  mode: BulkEditMode,
  targetType: 'expense' | 'income',
  category: string,
  sourceCurrency: string,
  targetCurrency: string,
  rate: string,
  direction: 'multiply' | 'divide',
  keepOriginalInNotes: boolean,
  splitAmount: string,
): BulkEditOperation {
  if (mode === 'assign') return { type: 'assignCategory', targetType, category: category.trim() };
  if (mode === 'convert') return { type: 'convertCurrency', sourceCurrency, targetCurrency, rate, direction, keepOriginalInNotes };
  if (mode === 'split') return { type: 'split', splitAmount, category: category.trim() };
  return { type: 'delete' };
}

export function yearBulkEditAvailability(legacy: boolean, locked: boolean, rowCount: number, busy: boolean) {
  return { visible: !legacy && !locked, disabled: rowCount === 0 || busy };
}

export function stagedBulkEditAvailability(rowCount: number, busy: boolean) {
  return { visible: rowCount > 0, disabled: busy };
}

export async function applyBulkEditInView(
  rows: StagedTransaction[],
  indexes: number[],
  operation: BulkEditOperation,
  staged: boolean,
  apply: (rows: CommittedTransaction[], indexes: number[], operation: BulkEditOperation) => Promise<CommittedTransaction[]>,
  persist: (rows: CommittedTransaction[]) => Promise<boolean>,
  setStaged: (rows: StagedTransaction[]) => void,
  setError: (message: string) => void,
): Promise<boolean> {
  try {
    const updated = await apply(rows, indexes, operation);
    if (staged) {
      if (operation.type === 'delete') {
        const removed = new Set(indexes);
        const original = rows.filter((_, index) => !removed.has(index));
        setStaged(updated.map((row, index) => ({ ...original[index], ...row })));
      } else if (operation.type === 'split') {
        // Rust keeps original rows in place and appends split-offs in original-row order.
        const splitSources = [...indexes].sort((left, right) => left - right);
        setStaged(updated.map((row, index) => {
          const sourceIndex = index < rows.length ? index : splitSources[index - rows.length];
          return { ...rows[sourceIndex], ...row };
        }));
      } else {
        setStaged(updated.map((row, index) => ({ ...rows[index], ...row })));
      }
      return true;
    }
    return await persist(updated);
  } catch (cause) {
    setError(cause instanceof Error ? cause.message : String(cause));
    return false;
  }
}

export function seedBulkEditFilters(filters: TransactionFilters): TransactionFilters {
  return { ...filters };
}

export function bulkCandidateIndexes(
  rows: CommittedTransaction[],
  filters: TransactionFilters,
  mode: BulkEditMode,
  targetType: 'expense' | 'income',
  sourceCurrency: string,
): number[] {
  return filterTransactionIndexes(rows, filters).filter(index => {
    const row = rows[index];
    if (mode === 'assign') return row.type === targetType;
    if (mode === 'split') return row.type !== 'skip';
    if (mode === 'convert') return row.type !== 'skip' && row.currency.trim() === sourceCurrency;
    return true;
  });
}

export function currencyChoices(rows: CommittedTransaction[], filters: TransactionFilters): string[] {
  return [...new Set(filterTransactionIndexes(rows, filters)
    .map(index => rows[index])
    .filter(row => row.type !== 'skip')
    .map(row => row.currency.trim())
    .filter(Boolean))].sort((left, right) => left.localeCompare(right));
}

export function toggleSelection(selected: ReadonlySet<number>, index: number, checked: boolean): Set<number> {
  const next = new Set(selected);
  if (checked) next.add(index);
  else next.delete(index);
  return next;
}

export function selectionForCandidates(indexes: number[], checked: boolean): Set<number> {
  return checked ? new Set(indexes) : new Set();
}

export function candidateRowClass(selected: ReadonlySet<number>, index: number): string {
  return selected.has(index) ? '' : 'unselected';
}
