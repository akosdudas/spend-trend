import type { CommittedTransaction, StagedTransaction } from '../types';

/** The one-way staged-to-committed lifecycle conversion, used only when committing. */
export function toCommittedTransactions(
  rows: readonly StagedTransaction[],
): CommittedTransaction[] {
  return rows.map(row => ({
    date: row.date,
    amount: row.amount,
    currency: row.currency,
    type: row.type,
    rawDescription: row.rawDescription,
    category: row.category,
    notes: row.notes,
  }));
}
