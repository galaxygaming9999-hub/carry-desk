import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contractMultiplier } from '../server/markets.ts';

test('contract multipliers from perp symbols', () => {
  assert.equal(contractMultiplier('1000BONKUSDT'), 1000);
  assert.equal(contractMultiplier('kBONK-USD'), 1000);
  assert.equal(contractMultiplier('1000000MOGUSDT'), 1_000_000);
  assert.equal(contractMultiplier('1MBABYDOGEUSDT'), 1_000_000);
  assert.equal(contractMultiplier('SOLUSDT'), 1);
  assert.equal(contractMultiplier('KAITOUSDT'), 1); // capital K is a real ticker, not a multiplier
  assert.equal(contractMultiplier('XYZ:TSLA-USD'), 1);
});
