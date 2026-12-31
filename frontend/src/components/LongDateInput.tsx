import { formatDate } from '../dateFormat';

export function LongDateInput({ value, onChange, ariaLabel, autoFocus = false, min, max, shortMonth = false }: {
  value: string;
  onChange: (value: string) => void;
  ariaLabel?: string;
  autoFocus?: boolean;
  min?: string;
  max?: string;
  shortMonth?: boolean;
}) {
  return <span className="long-date-input">
    <input
      type="date"
      autoFocus={autoFocus}
      aria-label={ariaLabel}
      min={min}
      max={max}
      value={value}
      onChange={event => onChange(event.target.value)}
    />
    <span aria-hidden="true">{value ? formatDate(value, true, shortMonth ? 'short' : 'long') : shortMonth ? 'Date' : 'Month Day'}</span>
  </span>;
}
