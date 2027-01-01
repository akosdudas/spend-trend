import assert from 'node:assert/strict';
import test from 'node:test';
import type { CommittedTransaction } from '../src/types.ts';
import { filterTransactionIndexes } from '../src/features/transactions/transactionFilters.ts';
import { removeFilterReviewIndexes, transactionFilterReview } from '../src/features/transactions/useStickyTransactionFilters.ts';

const rows: CommittedTransaction[] = [
  { date: '2024-12-31', amount: '-12.50', currency: 'USD', type: 'expense', rawDescription: 'Market', category: 'Food', notes: 'weekly shop' },
  { date: '2025-01-02', amount: '100', currency: 'USD', type: 'income', rawDescription: 'Pay', category: 'Salary', notes: '' },
  { date: '2025-02-03', amount: '-8', currency: 'EUR', type: 'expense', rawDescription: 'Coffee', category: '', notes: '' },
  { date: '2025-02-04', amount: '-3', currency: 'EUR', type: 'skip', rawDescription: 'Transfer', category: '', notes: '' },
];

const noFilters = {
  search: '',
  fromDate: '',
  toDate: '',
  type: 'all' as const,
  category: 'all',
  uncategorizedOnly: false,
};

test('filters staged-style rows across years and combines filters', () => {
  assert.deepEqual(filterTransactionIndexes(rows, {
    ...noFilters,
    fromDate: '2025-01-01',
    toDate: '2025-02-03',
    type: 'expense',
  }), [2]);
  assert.deepEqual(filterTransactionIndexes(rows, {
    ...noFilters,
    search: 'WEEKLY',
    category: 'Food',
  }), [0]);
});

test('uncategorized filter excludes skipped rows and clear state returns all rows', () => {
  assert.deepEqual(filterTransactionIndexes(rows, { ...noFilters, uncategorizedOnly: true }), [2]);
  assert.deepEqual(filterTransactionIndexes(rows, noFilters), [0, 1, 2, 3]);
});

test('filtered review keeps original matches visible after edits', () => {
  const edited = rows.map((row, index) => index === 2 ? { ...row, category: 'Food' } : row);
  assert.deepEqual(transactionFilterReview(edited, { ...noFilters, uncategorizedOnly: true }, [2]), { indexes: [2] });
});

test('filter review membership removes deleted rows and shifts following indexes', () => {
  assert.deepEqual(removeFilterReviewIndexes([1, 3, 5], [1, 4]), [2, 3]);
});
