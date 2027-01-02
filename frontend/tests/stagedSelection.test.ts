import assert from 'node:assert/strict';
import test from 'node:test';
import type { StagedTransaction } from '../src/types.ts';
import { partitionSelectedRows, remapSelectionAfterRemoval, selectedRowIndexes, setRowsSelected } from '../src/utils/stagedSelection.ts';

const rows: StagedTransaction[] = [
  { date: '2027-01-01', amount: '-10.00', currency: 'EUR', type: 'expense', rawDescription: 'One', category: 'Bills', notes: '', sourceProfile: 'Bank' },
  { date: '2027-01-02', amount: '-20.00', currency: 'EUR', type: 'expense', rawDescription: 'Two', category: 'Food', notes: '' },
  { date: '2027-01-03', amount: '30.00', currency: 'EUR', type: 'income', rawDescription: 'Three', category: 'Salary', notes: '' },
];

test('selected row indexes are valid, unique, and ordered', () => {
  assert.deepEqual(selectedRowIndexes(3, new Set([2, 0, 2, -1, 4, 1.5])), [0, 2]);
});

test('partitioning commits only selected rows and leaves the others in their original order', () => {
  const result = partitionSelectedRows(rows, new Set([2, 0]));
  assert.deepEqual(result.selectedIndexes, [0, 2]);
  assert.deepEqual(result.selectedRows, [rows[0], rows[2]]);
  assert.deepEqual(result.remainingRows, [rows[1]]);
  assert.equal(result.remainingRows[0], rows[1], 'unselected metadata and object identity are retained');
});

test('selecting visible rows preserves selections hidden by filters', () => {
  const selected = setRowsSelected(new Set([0, 3]), [1, 2], true);
  assert.deepEqual([...selected].sort(), [0, 1, 2, 3]);
  const cleared = setRowsSelected(selected, [1, 2], false);
  assert.deepEqual([...cleared].sort(), [0, 3]);
});

test('selection indexes follow rows after a deletion', () => {
  const selected = remapSelectionAfterRemoval(new Set([0, 2, 4]), [1, 3]);
  assert.deepEqual([...selected].sort(), [0, 1, 2]);
  assert.equal(remapSelectionAfterRemoval(new Set([1]), [1]).size, 0);
});
