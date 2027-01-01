import { useState } from 'react';
import type { CommittedTransaction } from '../../types';
import { filterTransactionIndexes, type TransactionFilters } from './transactionFilters.ts';

export function mergeFilterReviewIndexes(original: number[], current: number[]): number[] {
  return [...new Set([...original, ...current])].sort((left, right) => left - right);
}

export function removeFilterReviewIndexes(original: number[], removed: number[]): number[] {
  const removedSet = new Set(removed);
  return original
    .filter(index => !removedSet.has(index))
    .map(index => index - removed.filter(removedIndex => removedIndex < index).length);
}

export function transactionFilterReview(rows: CommittedTransaction[], filters: TransactionFilters, originalIndexes: number[]) {
  const currentIndexes = filterTransactionIndexes(rows, filters);
  return { indexes: mergeFilterReviewIndexes(originalIndexes, currentIndexes).filter(index => index < rows.length) };
}

export function useStickyTransactionFilters(rows: CommittedTransaction[], filters: TransactionFilters, scope: string | number = '') {
  const filterKey = JSON.stringify([scope, filters]);
  const currentIndexes = filterTransactionIndexes(rows, filters);
  const [reviewSet, setReviewSet] = useState(() => ({ filterKey, indexes: currentIndexes }));

  // Reset membership as part of the filter-change render, before the table can
  // unmount a focused editor using the previous filter set.
  if (reviewSet.filterKey !== filterKey) {
    setReviewSet({ filterKey, indexes: currentIndexes });
  }

  const originalIndexes = reviewSet.filterKey === filterKey ? reviewSet.indexes : currentIndexes;
  const review = transactionFilterReview(rows, filters, originalIndexes);

  return {
    ...review,
    removeIndexes: (removed: number[]) => setReviewSet(current => {
      const baseline = current.filterKey === filterKey
        ? current.indexes
        : filterTransactionIndexes(rows, filters);
      return { filterKey, indexes: removeFilterReviewIndexes(baseline, removed) };
    }),
    insertAfter: (index: number) => setReviewSet(current => {
      const baseline = current.filterKey === filterKey
        ? current.indexes
        : filterTransactionIndexes(rows, filters);
      const wasInReviewSet = baseline.includes(index);
      return {
        filterKey,
        indexes: [...baseline.map(item => item > index ? item + 1 : item), ...(wasInReviewSet ? [index + 1] : [])],
      };
    }),
  };
}
