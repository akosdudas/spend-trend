export function selectedRowIndexes(rowCount: number, selected: ReadonlySet<number>): number[] {
  return [...selected]
    .filter(index => Number.isInteger(index) && index >= 0 && index < rowCount)
    .sort((left, right) => left - right);
}

export function partitionSelectedRows<T>(rows: readonly T[], selected: ReadonlySet<number>) {
  const selectedIndexes = selectedRowIndexes(rows.length, selected);
  const selectedSet = new Set(selectedIndexes);
  return {
    selectedIndexes,
    selectedRows: rows.filter((_, index) => selectedSet.has(index)),
    remainingRows: rows.filter((_, index) => !selectedSet.has(index)),
  };
}

export function setRowsSelected(
  selected: ReadonlySet<number>,
  indexes: readonly number[],
  checked: boolean,
): Set<number> {
  const next = new Set(selected);
  for (const index of indexes) {
    if (checked) next.add(index);
    else next.delete(index);
  }
  return next;
}

export function remapSelectionAfterRemoval(
  selected: ReadonlySet<number>,
  removed: readonly number[],
): Set<number> {
  const removedSet = new Set(removed);
  return new Set([...selected]
    .filter(index => !removedSet.has(index))
    .map(index => index - [...removedSet].filter(removedIndex => removedIndex < index).length));
}
