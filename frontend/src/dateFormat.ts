const monthFormatters = {
  long: new Intl.DateTimeFormat(undefined, { month: 'long', timeZone: 'UTC' }),
  short: new Intl.DateTimeFormat(undefined, { month: 'short', timeZone: 'UTC' }),
};

export function formatDate(value: string, includeYear = true, monthStyle: 'long' | 'short' = 'long'): string {
  const parsed = parseIsoDate(value);
  if (!parsed) return value;
  const [year, month, day] = parsed;
  const formatted = `${monthName(year, month, monthStyle)} ${day}`;
  return includeYear ? `${year} ${formatted}` : formatted;
}

function parseIsoDate(value: string): [number, number, number] | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const [, year, month, day] = match.map(Number);
  if (!isValidDate(year, month, day)) return null;
  return [year, month, day];
}

function isValidDate(year: number, month: number, day: number): boolean {
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year
    && date.getUTCMonth() === month - 1
    && date.getUTCDate() === day;
}

function monthName(year: number, month: number, style: 'long' | 'short'): string {
  return monthFormatters[style].format(new Date(Date.UTC(year, month - 1, 1)));
}
