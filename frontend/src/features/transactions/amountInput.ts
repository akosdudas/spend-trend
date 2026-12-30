/** Normalize a manually typed decimal separator without interpreting thousands separators. */
export function normalizeTypedAmount(value: string): string {
  const trimmed = value.trim();
  const commas = trimmed.match(/,/g)?.length ?? 0;
  const normalized = commas === 1 && !trimmed.includes('.') ? trimmed.replace(',', '.') : trimmed;
  return normalized.endsWith('.') ? normalized.slice(0, -1) : normalized;
}
