import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildMatrix, spreads } from '../shared/matrix.ts';
import type { AssetRow, PerpRow } from '../shared/types.ts';

const row = (key: string, symbol: string): AssetRow => ({
  key, kind: 'crypto', symbol, name: symbol, market: { session: 'always', label: '' }, referencePrice: 1, referenceSource: '',
  spot: [], perpCount: 0, rankableCount: 0, totalOiUsd: 0, oiWeightedApr: 0, medianApr: 0,
});
const perp = (exchangeId: string, symbol: string, apr: number, oi: number, extra: Partial<PerpRow> = {}): PerpRow => ({
  exchangeId, market: exchangeId, symbol, price: 1, index: 1, basis: 0, fundingRatePct: apr, intervalHours: 8,
  intervalSource: 'venue-api', apr, openInterestUsd: oi, volume24hUsd: 0, takerFee: 0.0005, solana: false,
  lastTradedAt: 0, rankable: true, flags: [], ...extra,
});

test('matrix keeps the deepest usable market per venue', () => {
  const m = buildMatrix([row('coin:a', 'A')], {
    'coin:a': [
      perp('bin', 'AUSDT', 0.10, 5e6),
      perp('bin', 'AUSDC', 0.30, 1e6),                       // less OI: dropped
      perp('hl', 'A-USD', 0.05, 2e6),
      perp('x', '1000A', 0.9, 9e6, { flags: ['unit mismatch'], rankable: false }), // broken: never shown
    ],
  });
  assert.deepEqual(Object.keys(m.rows[0].cells).sort(), ['bin', 'hl']);
  assert.equal(m.rows[0].cells.bin.symbol, 'AUSDT');
  assert.equal(m.venues[0].exchangeId, 'bin');
});

test('Solana venues are always columns and come first', () => {
  const perps: Record<string, PerpRow[]> = { 'coin:a': [] };
  for (let i = 0; i < 20; i++) perps['coin:a'].push(perp(`v${i}`, 'A', 0.1, 1e7 - i));
  perps['coin:a'].push(perp('pacifica', 'A', 0.1, 1, { solana: true }));
  const m = buildMatrix([row('coin:a', 'A')], perps, 5);
  assert.equal(m.venues.length, 6);
  assert.equal(m.venues[0].exchangeId, 'pacifica');
});

test('spread: short the highest, long the lowest, ranked and liquid only', () => {
  const m = buildMatrix([row('coin:a', 'A')], {
    'coin:a': [
      perp('bin', 'A1', 0.20, 5e6, { takerFee: 0.0005 }),
      perp('hl', 'A2', -0.05, 5e6, { takerFee: 0.00045 }),
      perp('okx', 'A3', 0.50, 5e6, { rankable: false, intervalSource: 'assumed', flags: ['interval assumed'] }),
      perp('thin', 'A4', -0.40, 1e5, { flags: ['thin'], rankable: false }),
    ],
  });
  const [s] = spreads(m);
  assert.equal(s.short.exchangeId, 'bin');
  assert.equal(s.long.exchangeId, 'hl');
  assert.ok(Math.abs(s.spreadApr - 0.25) < 1e-12);
  assert.ok(Math.abs(s.feesFraction - 2 * (0.0005 + 0.00045)) < 1e-12);
  assert.ok(Math.abs(s.breakEvenDays - (0.0019 / 0.25) * 365) < 1e-9);
});

test('no spread with fewer than two ranked venues', () => {
  const m = buildMatrix([row('coin:a', 'A')], { 'coin:a': [perp('bin', 'A', 0.2, 5e6)] });
  assert.equal(spreads(m).length, 0);
});
