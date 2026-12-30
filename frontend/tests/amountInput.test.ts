import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeTypedAmount } from '../src/features/transactions/amountInput.ts';

test('manual amounts accept comma or period as the decimal separator', () => {
  assert.equal(normalizeTypedAmount('-12,34'), '-12.34');
  assert.equal(normalizeTypedAmount('-12.34'), '-12.34');
  assert.equal(normalizeTypedAmount('12,'), '12');
});

test('manual amount normalization does not guess mixed or grouped separators', () => {
  assert.equal(normalizeTypedAmount('1.234,56'), '1.234,56');
  assert.equal(normalizeTypedAmount('1,234'), '1.234');
});
