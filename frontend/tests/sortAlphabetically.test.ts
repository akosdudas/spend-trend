import test from 'node:test';
import assert from 'node:assert/strict';
import { sortAlphabetically } from '../src/utils/sortAlphabetically.ts';

test('sorts labels alphabetically without changing the source list', () => {
  const names = ['Group 10', 'banana', 'Group 2', 'Apple'];

  assert.deepEqual(sortAlphabetically(names), ['Apple', 'banana', 'Group 2', 'Group 10']);
  assert.deepEqual(names, ['Group 10', 'banana', 'Group 2', 'Apple']);
});
