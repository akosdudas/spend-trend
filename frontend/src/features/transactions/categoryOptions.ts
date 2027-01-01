import type { CategoryRule, CommittedTransaction, TransactionType } from '../../types';
import { sortAlphabetically } from '../../utils/sortAlphabetically.ts';

export type CategoryPools = Record<TransactionType, string[]>;

export function transactionCategoryPools(
  expenseCategories: string[],
  incomeCategories: string[],
  rows: CommittedTransaction[],
  staged: CommittedTransaction[],
  rules: CategoryRule[],
): CategoryPools {
  const pools: CategoryPools = { expense: [...expenseCategories], income: [...incomeCategories] };

  for (const row of [...rows, ...staged]) {
    if (row.type !== 'skip' && row.category.trim()) pools[row.type].push(row.category);
  }
  for (const rule of rules) {
    if (rule.type !== 'skip' && rule.category?.trim()) pools[rule.type].push(rule.category);
  }

  return {
    expense: sortAlphabetically([...new Set(pools.expense)]),
    income: sortAlphabetically([...new Set(pools.income)]),
  };
}

export function typeChangePatch(type: CommittedTransaction['type']): Pick<CommittedTransaction, 'type' | 'category'> {
  return { type, category: '' };
}
