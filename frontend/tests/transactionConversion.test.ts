import assert from 'node:assert/strict';
import test from 'node:test';
import type { CommittedTransaction, StagedTransaction } from '../src/types.ts';
import { toCommittedTransactions } from '../src/utils/transactionConversion.ts';

const committed: CommittedTransaction = {
  date: '2027-01-01', amount: '-10.00', currency: 'EUR', type: 'expense',
  rawDescription: 'Payment', category: 'Bills', notes: '',
};

const partner: CommittedTransaction = {
  date: '2027-01-02', amount: '10.00', currency: 'EUR', type: 'expense',
  rawDescription: 'Refund', category: 'Refunds', notes: '',
};

test('commit conversion constructs only the committed fields', () => {
  const staged: StagedTransaction = {
    ...committed,
    sourceDetails: [{ name: 'Reference', value: 'abc' }],
    sourceProfile: 'Everyday account',
    oppositePair: partner,
  };
  assert.deepEqual(toCommittedTransactions([staged]), [committed]);
});

test('commit conversion also accepts staged rows without metadata', () => {
  const staged: StagedTransaction = { ...committed };
  assert.deepEqual(toCommittedTransactions([staged]), [committed]);
});
