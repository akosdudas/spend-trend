import assert from 'node:assert/strict';
import test from 'node:test';
import type { CategoryRule, CommittedTransaction } from '../src/types.ts';
import { transactionCategoryPools, typeChangePatch } from '../src/features/transactions/categoryOptions.ts';

const row = (type: CommittedTransaction['type'], category: string): CommittedTransaction => ({
  date: '2025-01-01', amount: '1', currency: 'EUR', type,
  rawDescription: '', category, notes: '',
});

test('transaction category choices are separated by type and include each pool\'s known names', () => {
  const rules: CategoryRule[] = [
    { pattern: 'pay', type: 'income', category: 'Salary' },
    { pattern: 'market', type: 'expense', category: 'Groceries' },
    { pattern: 'move', type: 'skip', category: 'ignored' },
  ];

  assert.deepEqual(transactionCategoryPools(
    ['Rent', 'Groceries'],
    ['Interest'],
    [row('income', 'Salary'), row('expense', 'Dining'), row('skip', 'ignored')],
    [row('income', 'Bonus'), row('expense', 'Fuel')],
    rules,
  ), {
    expense: ['Dining', 'Fuel', 'Groceries', 'Rent'],
    income: ['Bonus', 'Interest', 'Salary'],
  });
});

test('changing to any transaction type clears the category', () => {
  assert.deepEqual(typeChangePatch('income'), { type: 'income', category: '' });
  assert.deepEqual(typeChangePatch('expense'), { type: 'expense', category: '' });
  assert.deepEqual(typeChangePatch('skip'), { type: 'skip', category: '' });
});
