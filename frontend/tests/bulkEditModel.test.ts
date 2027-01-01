import assert from 'node:assert/strict';
import test from 'node:test';
import type { StagedTransaction, CommittedTransaction } from '../src/types.ts';
import { applyBulkEditInView, buildBulkEditOperation, bulkCandidateIndexes, candidateRowClass, currencyChoices, seedBulkEditFilters, selectionForCandidates, stagedBulkEditAvailability, toggleSelection, yearBulkEditAvailability } from '../src/features/transactions/bulkEditModel.ts';
import type { TransactionFilters } from '../src/features/transactions/transactionFilters.ts';

const rows: CommittedTransaction[] = [
  { date: '2025-01-10', amount: '-55.00', currency: 'USD', type: 'expense', rawDescription: 'Rent', category: 'Home', notes: '' },
  { date: '2025-01-11', amount: '-12.00', currency: 'USD', type: 'expense', rawDescription: 'Market', category: 'Food', notes: '' },
  { date: '2025-01-12', amount: '-2.00', currency: 'EUR', type: 'expense', rawDescription: 'Coffee', category: 'Food', notes: '' },
  { date: '2025-01-13', amount: '100.00', currency: 'USD', type: 'income', rawDescription: 'Pay', category: 'Salary', notes: '' },
  { date: '2025-01-14', amount: '-500.00', currency: 'USD', type: 'skip', rawDescription: 'Transfer', category: '', notes: '' },
  { date: '2026-03-01', amount: '-20.00', currency: 'GBP', type: 'expense', rawDescription: 'Cab', category: 'Travel', notes: '' },
];

const all: TransactionFilters = {
  search: '', fromDate: '', toDate: '', type: 'all', category: 'all', uncategorizedOnly: false,
};

test('bulk dialog seeds a separate copy of the current filters', () => {
  const active: TransactionFilters = { ...all, search: ' rent ', fromDate: '2025-01-01', toDate: '2025-12-31', type: 'expense', category: 'Home', uncategorizedOnly: true };
  const seeded = seedBulkEditFilters(active);
  assert.deepEqual(seeded, active);
  assert.notEqual(seeded, active);
});

test('assign uses the selected pool while split includes both types and excludes skip rows', () => {
  const filters: TransactionFilters = { ...all, fromDate: '2025-01-01', toDate: '2025-12-31', type: 'expense' };
  assert.deepEqual(bulkCandidateIndexes(rows, filters, 'assign', 'expense', ''), [0, 1, 2]);
  assert.deepEqual(bulkCandidateIndexes(rows, filters, 'assign', 'income', ''), []);
  assert.deepEqual(bulkCandidateIndexes(rows, filters, 'split', 'expense', ''), [0, 1, 2]);
  assert.deepEqual(bulkCandidateIndexes(rows, all, 'split', 'expense', ''), [0, 1, 2, 3, 5]);
  assert.deepEqual(bulkCandidateIndexes(rows, all, 'split', 'income', ''), [0, 1, 2, 3, 5]);
});

test('staged-style unconstrained filters include multiple years while currency conversion excludes skip rows', () => {
  assert.deepEqual(bulkCandidateIndexes(rows, all, 'convert', 'expense', 'USD'), [0, 1, 3]);
  assert.deepEqual(bulkCandidateIndexes(rows, all, 'delete', 'expense', ''), [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(currencyChoices(rows, all), ['EUR', 'GBP', 'USD']);
});

test('selection defaults can be unchecked for exceptions and toggled all or clear all', () => {
  const candidates = [0, 1, 2, 3];
  let selected = selectionForCandidates(candidates, true);
  selected = toggleSelection(selected, 1, false);
  selected = toggleSelection(selected, 2, false);
  assert.deepEqual([...selected].sort(), [0, 3]);
  assert.equal(candidateRowClass(selected, 0), '');
  assert.equal(candidateRowClass(selected, 1), 'unselected');
  assert.equal(candidateRowClass(selected, 2), 'unselected');
  assert.equal(candidateRowClass(selected, 3), '');
  assert.deepEqual([...selectionForCandidates(candidates, true)], candidates);
  assert.equal(selectionForCandidates(candidates, false).size, 0);
});

test('year bulk edit is hidden for locked and legacy years and disabled for empty or busy years', () => {
  assert.deepEqual(yearBulkEditAvailability(false, false, 2, false), { visible: true, disabled: false });
  assert.deepEqual(yearBulkEditAvailability(true, false, 2, false), { visible: false, disabled: false });
  assert.deepEqual(yearBulkEditAvailability(false, true, 2, false), { visible: false, disabled: false });
  assert.equal(yearBulkEditAvailability(false, false, 0, false).disabled, true);
  assert.equal(yearBulkEditAvailability(false, false, 2, true).disabled, true);
});

test('staged bulk edit is available only with staged rows and is disabled while busy', () => {
  assert.deepEqual(stagedBulkEditAvailability(1, false), { visible: true, disabled: false });
  assert.deepEqual(stagedBulkEditAvailability(0, false), { visible: false, disabled: false });
  assert.equal(stagedBulkEditAvailability(3, true).disabled, true);
});

test('bulk actions carry trimmed categories, conversion choices, split amounts, or deletion', () => {
  assert.deepEqual(buildBulkEditOperation('assign', 'expense', '  New travel  ', '', '', '', 'multiply', true, ''), {
    type: 'assignCategory', targetType: 'expense', category: 'New travel',
  });
  assert.deepEqual(buildBulkEditOperation('convert', 'income', '', 'USD', 'EUR', '0,92', 'divide', true, ''), {
    type: 'convertCurrency', sourceCurrency: 'USD', targetCurrency: 'EUR', rate: '0,92', direction: 'divide', keepOriginalInNotes: true,
  });
  assert.equal((buildBulkEditOperation('convert', 'expense', '', 'USD', 'EUR', '400', 'multiply', false, '') as { keepOriginalInNotes: boolean }).keepOriginalInNotes, false);
  assert.deepEqual(buildBulkEditOperation('split', 'expense', ' Car ', '', '', '', 'multiply', true, '25.00'), {
    type: 'split', splitAmount: '25.00', category: 'Car',
  });
  assert.deepEqual(buildBulkEditOperation('delete', 'expense', '', '', '', '', 'multiply', false, ''), { type: 'delete' });
});

test('year apply persists the Rust-produced rows once, while staged apply replaces the queue in memory', async () => {
  const operation = buildBulkEditOperation('delete', 'expense', '', '', '', '', 'multiply', false, '');
  const updated = rows.slice(1);
  let applied = 0;
  let persisted = 0;
  let stagedRows: CommittedTransaction[] = [];
  const apply = async (_rows: CommittedTransaction[], indexes: number[]) => {
    applied++;
    assert.deepEqual(indexes, [0, 1]);
    return updated;
  };
  const persist = async (next: CommittedTransaction[]) => { persisted++; assert.equal(next, updated); return true; };
  const setStaged = (next: CommittedTransaction[]) => { stagedRows = next; };
  const setError = (message: string) => assert.fail(message);

  assert.equal(await applyBulkEditInView(rows, [0, 1], operation, false, apply, persist, setStaged, setError), true);
  assert.equal(applied, 1);
  assert.equal(persisted, 1);
  assert.equal(await applyBulkEditInView(rows, [0, 1], operation, true, apply, persist, setStaged, setError), true);
  assert.equal(applied, 2);
  assert.equal(persisted, 1);
  assert.deepEqual(stagedRows, updated);
});

test('staged bulk deletion keeps transient metadata aligned with the remaining rows', async () => {
  const staged = rows.slice(0, 2).map((row, index) => ({
    ...row,
    sourceDetails: [{ name: 'Reference', value: `ref-${index}` }],
    sourceProfile: `Profile ${index}`,
    oppositePair: rows[1 - index],
  }));
  let result: StagedTransaction[] = [];
  const updated = [staged[1]];
  const saved = await applyBulkEditInView(
    staged,
    [0],
    { type: 'delete' },
    true,
    async () => updated,
    async () => assert.fail('staged rows must not be persisted'),
    next => { result = next; },
    message => assert.fail(message),
  );
  assert.equal(saved, true);
  assert.deepEqual(result, [staged[1]]);
});

test('staged bulk deletion preserves a profile when it is the only metadata', async () => {
  const staged: StagedTransaction[] = rows.slice(0, 2).map((row, index) => ({
    ...row,
    sourceProfile: `Profile ${index}`,
  }));
  let result: StagedTransaction[] = [];
  const saved = await applyBulkEditInView(
    staged,
    [0],
    { type: 'delete' },
    true,
    async () => [rows[1]],
    async () => assert.fail('staged rows must not be persisted'),
    next => { result = next; },
    message => assert.fail(message),
  );
  assert.equal(saved, true);
  assert.deepEqual(result, [{ ...rows[1], sourceProfile: 'Profile 1' }]);
});

test('staged bulk split preserves source metadata on remainders and appended split-offs', async () => {
  const staged: StagedTransaction[] = rows.slice(0, 2).map((row, index) => ({
    ...row,
    sourceDetails: [{ name: 'Reference', value: `ref-${index}` }],
    sourceProfile: `Profile ${index}`,
    oppositePair: rows[1 - index],
  }));
  const updated: CommittedTransaction[] = [
    { ...rows[0], amount: '-51.67' },
    { ...rows[1], amount: '-8.67' },
    { ...rows[0], amount: '-3.33', category: 'Car', notes: '' },
    { ...rows[1], amount: '-3.33', category: 'Car', notes: '' },
  ];
  let result: StagedTransaction[] = [];
  const saved = await applyBulkEditInView(
    staged,
    [1, 0],
    { type: 'split', splitAmount: '3.33', category: 'Car' },
    true,
    async () => updated,
    async () => assert.fail('staged rows must not be persisted'),
    next => { result = next; },
    message => assert.fail(message),
  );

  assert.equal(saved, true);
  assert.equal(result.length, 4);
  assert.deepEqual(result.map(row => row.sourceProfile), [
    'Profile 0', 'Profile 1', 'Profile 0', 'Profile 1',
  ]);
  assert.deepEqual(result.map(row => row.sourceDetails?.[0].value), [
    'ref-0', 'ref-1', 'ref-0', 'ref-1',
  ]);
  assert.equal(result[2].oppositePair, staged[0].oppositePair);
  assert.equal(result[3].oppositePair, staged[1].oppositePair);
  assert.equal(result[2].notes, '');
});
