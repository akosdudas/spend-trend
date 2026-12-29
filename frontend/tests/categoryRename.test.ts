import assert from 'node:assert/strict';
import test from 'node:test';
import { expenseRulesTargeting, updateRulesForRename } from '../src/features/transactions/categoryRename.ts';

test('rename prompt lists only expense rules with the exact old target', () => {
  const rules = [
    { pattern: 'market', type: 'expense', category: 'food' },
    { pattern: 'other market', type: 'expense', category: 'food' },
    { pattern: 'market', type: 'income', category: 'food' },
    { pattern: 'market', type: 'expense', category: 'food and dining' },
    { pattern: 'transfer', type: 'skip', category: null },
  ];

  assert.deepEqual(expenseRulesTargeting(rules, 'food'), rules.slice(0, 2));
});

test('rename choices distinguish updating, keeping, and canceling rules', () => {
  assert.equal(updateRulesForRename('update'), true);
  assert.equal(updateRulesForRename('keep'), false);
  assert.equal(updateRulesForRename('cancel'), null);
});
