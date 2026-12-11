import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  fundingApr, basis, premium, median, normCdf, realizedDailyVol,
  shortLiquidationMove, touchProbability, carry, buyCost, sellCost,
} from '../shared/carry.ts';

const close = (a: number, b: number, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

test('funding APR respects the venue interval', () => {
  // 0.01% every 8h is the classic baseline: 0.0001 * 3 * 365 = 10.95%
  close(fundingApr(0.01, 8), 0.1095);
  // The same 0.01% paid hourly is 8x more
  close(fundingApr(0.01, 1), 0.876);
  // -0.005% every 4h: -0.00005 * 6 * 365
  close(fundingApr(-0.005, 4), -0.00005 * 6 * 365);
});

test('basis and premium signs', () => {
  close(basis(101, 100), 0.01);
  close(premium(99, 100), -0.01);
});

test('median ignores NaN', () => {
  assert.equal(median([3, NaN, 1, 2]), 2);
  assert.equal(median([4, 1, 2, 3]), 2.5);
  assert.ok(Number.isNaN(median([])));
});

test('normal CDF matches known values', () => {
  close(normCdf(0), 0.5, 1e-7);
  close(normCdf(1.96), 0.9750021, 1e-6);
  close(normCdf(-1), 0.1586553, 1e-6);
});

test('realized vol scales hourly returns to daily', () => {
  // Alternating +1% / -1% log returns: sample std of [+a,-a,...] ~ a, daily = a * sqrt(24)
  const a = 0.01;
  const closes = [100];
  for (let i = 0; i < 1000; i++) closes.push(closes[i] * Math.exp(i % 2 ? -a : a));
  close(realizedDailyVol(closes, 1), a * Math.sqrt(24), 1e-4);
});

test('short liquidation move', () => {
  // 1x with no maintenance margin: price must double
  close(shortLiquidationMove(1, 0), 1);
  // 5x, 1% maintenance: (0.2 - 0.01) / 1.01
  close(shortLiquidationMove(5, 0.01), 0.19 / 1.01);
});

test('touch probability is bounded and monotonic', () => {
  const p1 = touchProbability(0.2, 0.03, 7);
  const p2 = touchProbability(0.2, 0.03, 30);
  const p3 = touchProbability(0.4, 0.03, 30);
  assert.ok(p1 > 0 && p1 < p2 && p3 < p2 && p2 < 1);
  // z = ln(1.2) / (0.03 * sqrt(7)); p = 2 * (1 - N(z))
  close(p1, 2 * (1 - normCdf(Math.log(1.2) / (0.03 * Math.sqrt(7)))));
});

test('carry: worked example', () => {
  // $10,000 for 30 days, funding 0.01% per 8h, 0.3% spot round trip, 0.05% perp taker, spot 0.2% rich
  const r = carry({
    notionalUsd: 10_000, holdDays: 30, fundingRatePct: 0.01, fundingIntervalHours: 8,
    spotRoundTripCost: 0.003, perpTakerFee: 0.0005, entrySpread: 0.002,
  });
  close(r.fundingUsd, 10_000 * 0.0001 * 3 * 30, 1e-6); // $90
  close(r.spotCostUsd, 30, 1e-9);
  close(r.perpFeesUsd, 10, 1e-9);
  close(r.netIfGapStaysUsd, 50, 1e-6);
  close(r.spreadIfClosesUsd, -20, 1e-9);
  close(r.netIfGapClosesUsd, 30, 1e-6);
  close(r.netAprIfGapStays, 50 / 10_000 * 365 / 30, 1e-9);
  close(r.breakEvenDays, 40 / 3, 1e-9); // $40 fixed / $3 per day
});

test('carry: negative funding has no break-even', () => {
  const r = carry({
    notionalUsd: 1000, holdDays: 7, fundingRatePct: -0.01, fundingIntervalHours: 1,
    spotRoundTripCost: 0, perpTakerFee: 0, entrySpread: 0,
  });
  assert.ok(r.fundingUsd < 0);
  assert.ok(Number.isNaN(r.breakEvenDays));
});

test('quote costs against mid', () => {
  // Paid $1000 for 9.9 units at mid 100: effective 101.0101, cost ~1.0101%
  close(buyCost(1000, 9.9, 100), 1000 / 9.9 / 100 - 1);
  // Sold 10 units for $990 at mid 100: 1% cost
  close(sellCost(10, 990, 100), 0.01);
});
