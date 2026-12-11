import { test } from 'node:test';
import assert from 'node:assert/strict';
import { backtest } from '../shared/backtest.ts';

const H = 3_600_000;
const t0 = Date.UTC(2026, 11, 1);
const flat = (n: number, v: number) => Array.from({ length: n }, (_, i) => ({ t: t0 + i * H, v }));
const close = (a: number, b: number, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

test('flat prices: result is funding minus costs', () => {
  const r = backtest({
    sizeUsd: 10_000, spot: flat(25, 100), perp: flat(25, 100),
    funding: Array.from({ length: 24 }, (_, i) => ({ t: t0 + (i + 1) * H, v: 0.0001 })), // 0.01%/h
    spotRoundTrip: 0.001, perpTaker: 0.0005,
  })!;
  assert.equal(r.settlements, 24);
  close(r.fundingUsd, 24 * 0.0001 * 10_000);
  close(r.costsUsd, 10_000 * 0.001 + 2 * 10_000 * 0.0005);
  close(r.totalUsd, 24 - 20);
  close(r.hedgePnlUsd, 0);
  close(r.hours, 24);
});

test('a price move cancels between the legs', () => {
  const spot = flat(3, 100).map((p, i) => ({ ...p, v: [100, 150, 80][i] }));
  const perp = spot.map((p) => ({ ...p }));
  const r = backtest({ sizeUsd: 1000, spot, perp, funding: [], spotRoundTrip: 0, perpTaker: 0 })!;
  close(r.totalUsd, 0);
  close(r.steps[1].spotPnl, 500);
  close(r.steps[1].perpPnl, -500);
});

test('a widening gap shows as hedge PnL and drawdown', () => {
  const spot = flat(3, 100).map((p, i) => ({ ...p, v: [100, 98, 100][i] }));
  const r = backtest({ sizeUsd: 1000, spot, perp: flat(3, 100), funding: [], spotRoundTrip: 0, perpTaker: 0 })!;
  close(r.steps[1].total, -20);
  close(r.maxDrawdownUsd, 20);
  close(r.worstGap, -0.02);
  close(r.totalUsd, 0);
});

test('spot gaps are filled with the last trade; funding outside the window is ignored', () => {
  const spot = [{ t: t0, v: 100 }, { t: t0 + 3 * H, v: 100 }];
  const r = backtest({
    sizeUsd: 100, spot, perp: flat(4, 100),
    funding: [{ t: t0 - H, v: 1 }, { t: t0 + 2 * H, v: 0.01 }, { t: t0 + 10 * H, v: 1 }],
    spotRoundTrip: 0, perpTaker: 0,
  })!;
  assert.equal(r.steps.length, 4);
  assert.equal(r.settlements, 1);
  close(r.totalUsd, 1);
});

test('null without overlapping data', () => {
  assert.equal(backtest({ sizeUsd: 1, spot: [], perp: flat(2, 1), funding: [], spotRoundTrip: 0, perpTaker: 0 }), null);
});
