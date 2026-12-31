import assert from 'node:assert/strict';
import test from 'node:test';
import { rulesTargeting, updateRulesForRename } from '../src/features/transactions/categoryRename.ts';

test('rename prompt lists same-type rules with the exact old target', () => {
  const rules = [
    { pattern: 'market', type: 'expense', category: 'food' },
    { pattern: 'other market', type: 'expense', category: 'food' },
    { pattern: 'market', type: 'income', category: 'food' },
    { pattern: 'market', type: 'expense', category: 'food and dining' },
    { pattern: 'transfer', type: 'skip', category: null },
  ];

  assert.deepEqual(rulesTargeting(rules, 'expense', 'food'), rules.slice(0, 2));
  assert.deepEqual(rulesTargeting(rules, 'income', 'food'), rules.slice(2, 3));
});

test('rename choices distinguish updating, keeping, and canceling rules', () => {
  assert.equal(updateRulesForRename('update'), true);
  assert.equal(updateRulesForRename('keep'), false);
  assert.equal(updateRulesForRename('cancel'), null);
});
