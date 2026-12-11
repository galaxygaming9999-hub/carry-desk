import { test } from 'node:test';
import assert from 'node:assert/strict';
import { _setIntervals, intervalFor, venue } from '../server/venues.ts';
import { fundingApr } from '../shared/carry.ts';

test('per-market venues are assumed until their table loads', () => {
  assert.deepEqual(intervalFor('kumex', 'SOLUSDTM'), { hours: 8, source: 'assumed' });
  _setIntervals('kumex', [['SOLUSDTM', 4]]);
  assert.deepEqual(intervalFor('kumex', 'SOLUSDTM'), { hours: 4, source: 'venue-api' });
  assert.deepEqual(intervalFor('kumex', 'NOPEUSDTM'), { hours: 8, source: 'assumed' });
});

test('CoinGecko symbols are mapped to venue symbols', () => {
  _setIntervals('bitget_futures', [['SOLUSDT', 4]]);
  assert.equal(intervalFor('bitget_futures', 'SOLUSDT_UMCBL').hours, 4);
  _setIntervals('aster', [['SOLUSDT', 8]]);
  assert.equal(intervalFor('aster', 'SOL-USDT').source, 'venue-api');
});

test('Binance: absent from fundingInfo means the 8h default', () => {
  _setIntervals('binance_futures', [['TSLAUSDT', 8], ['XUSDT', 4]]);
  assert.deepEqual(intervalFor('binance_futures', 'SOLUSDT'), { hours: 8, source: 'venue-api' });
  assert.equal(intervalFor('binance_futures', 'XUSDT').hours, 4);
});

test('hourly venues checked against their APIs', () => {
  for (const id of ['hyperliquid', 'phoenix', 'pacifica', 'bulk', 'lighter', 'dydx_chain', 'kraken_futures', 'gmx-perpetuals-v2-solana']) {
    assert.deepEqual(intervalFor(id, 'ANY'), { hours: 1, source: 'checked' }, id);
  }
  assert.equal(intervalFor('okex_swap', 'SOL-USDT-SWAP').source, 'assumed');
  assert.equal(venue('gate_futures').rateMismatch, true);
});

test('the interval matters: same CoinGecko rate, 1h vs 8h', () => {
  // Phoenix SOL, 2026-12-11: CoinGecko 0.0011933 (% per hour) -> 10.45% APR
  assert.ok(Math.abs(fundingApr(0.0011933, 1) - 0.10453) < 1e-4);
  assert.ok(Math.abs(fundingApr(0.0011933, 8) - 0.10453 / 8) < 1e-4);
});
