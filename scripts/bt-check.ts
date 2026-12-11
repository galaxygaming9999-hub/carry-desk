// Replays the carry trade over the last 7 days for a few markets against the running server.
// Usage: npm run dev (in another terminal), then: npx tsx scripts/bt-check.ts
import { backtest } from '../shared/backtest.ts';

const base = process.env.BASE_URL ?? 'http://localhost:8787';
const assets = await fetch(`${base}/api/assets`).then((r) => r.json());
const keyOf = (sym: string) => assets.rows.find((r: { symbol: string }) => r.symbol === sym)?.key as string | undefined;

for (const [sym, ex] of [['NVDA', 'hyperliquid'], ['TSLA', 'binance_futures'], ['SOL', 'pacifica'], ['SOL', 'binance_futures']] as const) {
  const key = keyOf(sym);
  if (!key) { console.log(sym, 'not in universe'); continue; }
  const d = await fetch(`${base}/api/assets/${encodeURIComponent(key)}`).then((r) => r.json());
  const p = d.perps.filter((x: { exchangeId: string }) => x.exchangeId === ex).sort((a: { openInterestUsd: number }, b: { openInterestUsd: number }) => b.openInterestUsd - a.openInterestUsd)[0];
  if (!p) { console.log(sym, ex, 'no market'); continue; }
  const bd = await fetch(`${base}/api/backtest-data?key=${encodeURIComponent(key)}&exchange=${ex}&symbol=${encodeURIComponent(p.symbol)}`).then((r) => r.json());
  if (bd.error) { console.log(sym, ex, bd.error); continue; }
  const r = backtest({ sizeUsd: 10_000, spot: bd.spot, perp: bd.perp, funding: bd.funding, spotRoundTrip: 0.001, perpTaker: p.takerFee });
  console.log(`${sym} ${ex} ${p.symbol}: spot ${bd.spot.length} perp ${bd.perp.length} funding ${bd.funding.length} | ${bd.perpSource}`);
  if (r) {
    console.log(`  ${r.hours}h  funding $${r.fundingUsd.toFixed(2)}  hedge $${r.hedgePnlUsd.toFixed(2)}  costs $${r.costsUsd.toFixed(2)}  ` +
      `total $${r.totalUsd.toFixed(2)} (${(r.apr * 100).toFixed(1)}% APR)  max drawdown $${r.maxDrawdownUsd.toFixed(2)}  ` +
      `gap ${(r.worstGap * 1e4).toFixed(0)} to ${(r.bestGap * 1e4).toFixed(0)} bp`);
  }
}
