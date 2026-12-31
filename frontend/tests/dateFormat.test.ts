import assert from 'node:assert/strict';
import test from 'node:test';
import { formatDate } from '../src/dateFormat.ts';

test('formats ISO dates with a localized month and day, optionally omitting the year', () => {
  const month = new Intl.DateTimeFormat(undefined, { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2026, 11, 1)));
  assert.equal(formatDate('2026-12-30'), `2026 ${month} 30`);
  assert.equal(formatDate('2026-12-30', false), `${month} 30`);
});

test('formats filter dates with the operating-system locale abbreviated month', () => {
  const month = new Intl.DateTimeFormat(undefined, { month: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(2026, 11, 1)));
  assert.equal(formatDate('2026-12-30', true, 'short'), `2026 ${month} 30`);
});
