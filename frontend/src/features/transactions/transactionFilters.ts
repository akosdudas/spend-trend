import type { CommittedTransaction } from '../../types';

export interface TransactionFilters {
  search: string;
  fromDate: string;
  toDate: string;
  type: 'all' | CommittedTransaction['type'];
  category: string;
  uncategorizedOnly: boolean;
}

export function filterTransactionIndexes(rows: CommittedTransaction[], filters: TransactionFilters): number[] {
  const search = filters.search.trim().toLocaleLowerCase();
  return rows.flatMap((row, index) => {
    const matchesSearch = !search || [row.amount, row.currency, row.type, row.rawDescription, row.category, row.notes]
      .some(value => value.toLocaleLowerCase().includes(search));
    const uncategorized = row.type !== 'skip' && !row.category.trim();
    return matchesSearch
      && (!filters.fromDate || row.date >= filters.fromDate)
      && (!filters.toDate || row.date <= filters.toDate)
      && (filters.type === 'all' || row.type === filters.type)
      && (filters.category === 'all' || row.category === filters.category)
      && (!filters.uncategorizedOnly || uncategorized)
      ? [index]
      : [];
  });
}
