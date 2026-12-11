import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toCsv } from '../shared/csv.ts';

test('quotes commas, quotes and newlines; blanks non-finite numbers', () => {
  assert.equal(toCsv(['a', 'b'], [['x,y', 'say "hi"'], [NaN, 0.1234567]]), 'a,b\r\n"x,y","say ""hi"""\r\n,0.1234567\r\n');
});
