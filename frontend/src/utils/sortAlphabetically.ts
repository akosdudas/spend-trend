const alphabetical = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

export function sortAlphabetically(values: string[]): string[] {
  return [...values].sort(alphabetical.compare);
}
