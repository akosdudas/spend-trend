import assert from 'node:assert/strict';
import test from 'node:test';
import { commitRuleDeletion, indexedRulesOfType, runRuleDeleteChoice } from '../src/features/rules/ruleReview.ts';

test('review rows retain original rules.json indexes and duplicate instances in their order', () => {
  const rules = [
    { pattern: 'same', type: 'expense' as const, category: 'food' },
    { pattern: 'salary', type: 'income' as const, category: 'pay' },
    { pattern: 'same', type: 'expense' as const, category: 'food' },
    { pattern: 'transfer', type: 'skip' as const, category: null },
    { pattern: 'later', type: 'expense' as const, category: 'other' },
  ];

  assert.deepEqual(indexedRulesOfType(rules, 'expense').map(item => item.index), [0, 2, 4]);
  assert.deepEqual(indexedRulesOfType(rules, 'expense').map(item => item.rule.pattern), ['same', 'same', 'later']);
  assert.deepEqual(indexedRulesOfType(rules, 'income').map(item => item.index), [1]);
  assert.deepEqual(indexedRulesOfType(rules, 'skip').map(item => item.index), [3]);
});

test('cancel never invokes deletion and failed persistence does not finalize removal', async () => {
  let removeCalls = 0;
  let finalized = 0;
  runRuleDeleteChoice('cancel', () => { removeCalls += 1; });
  assert.equal(removeCalls, 0);

  const deleted = await commitRuleDeletion(async () => {
    removeCalls += 1;
    return false;
  }, () => { finalized += 1; });
  assert.equal(deleted, false);
  assert.equal(removeCalls, 1);
  assert.equal(finalized, 0);
});

test('confirmed and successfully persisted deletion finalizes exactly once', async () => {
  let removeCalls = 0;
  let finalized = 0;
  runRuleDeleteChoice('confirm', () => { removeCalls += 1; });
  const deleted = await commitRuleDeletion(async () => true, () => { finalized += 1; });
  assert.equal(deleted, true);
  assert.equal(removeCalls, 1);
  assert.equal(finalized, 1);
});
