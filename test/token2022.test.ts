import { test } from 'node:test';
import assert from 'node:assert/strict';
import { effectiveMultiplier, mintFacts } from '../shared/token2022.ts';

// Values read from mainnet on 2026-12-11 (NVDAx and SPYx mints).
const nvdax = { multiplier: '1.001701196801074', newMultiplier: '1.0028200945446666', newMultiplierEffectiveTimestamp: 1796175000 };

test('new multiplier applies once its time has passed', () => {
  assert.equal(effectiveMultiplier(nvdax, 1796175000).multiplier, 1.0028200945446666);
  assert.equal(effectiveMultiplier(nvdax, 1796953000).pending, undefined);
});

test('before the effective time, the current one applies and the change is pending', () => {
  const r = effectiveMultiplier(nvdax, 1796174999);
  assert.equal(r.multiplier, 1.001701196801074);
  assert.deepEqual(r.pending, { multiplier: 1.0028200945446666, at: 1796175000 });
});

test('no schedule, and garbage, fall back safely', () => {
  assert.equal(effectiveMultiplier({ multiplier: '1', newMultiplier: '1', newMultiplierEffectiveTimestamp: 0 }, 5).multiplier, 1);
  assert.equal(effectiveMultiplier({ multiplier: 'x', newMultiplier: '2', newMultiplierEffectiveTimestamp: 1 }, 5).multiplier, 1);
});

test('mint facts: multiplier, transfer fee, program', () => {
  const f = mintFacts({
    extensions: [
      { extension: 'scaledUiAmountConfig', state: nvdax },
      { extension: 'transferFeeConfig', state: { newerTransferFee: { epoch: 1, transferFeeBasisPoints: 25, maximumFee: 1e9 } } },
    ],
  }, 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb', 1796953000);
  assert.equal(f.multiplier, 1.0028200945446666);
  assert.equal(f.transferFeeBps, 25);
  assert.equal(f.token2022, true);
  assert.deepEqual(mintFacts(undefined, 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', 0), { multiplier: 1, transferFeeBps: 0, token2022: false });
});

test('a pool price per token over the multiplier gives the price per share', () => {
  // NVDAx pool showed +9 bp raw against the perp index; per share it is about -19 bp.
  const raw = 1.0009, m = 1.0028200945446666;
  assert.ok(Math.abs((raw / m - 1) * 1e4 - -19.2) < 0.5);
});
