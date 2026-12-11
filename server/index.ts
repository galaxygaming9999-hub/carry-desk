import express from 'express';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { plan, poolOhlcv } from './coingecko.ts';
import { callLog } from './http.ts';
import { snapshot } from './markets.ts';
import { historyFor, record } from './history.ts';
import { isAddress, mintDecimals, roundTrip, walletBalances } from './solana.ts';
import { realizedDailyVol } from '../shared/carry.ts';
import { statusFor } from '../shared/market-hours.ts';
import { fundingHistory } from './funding-history.ts';
import { buildMatrix } from '../shared/matrix.ts';
import type { AssetDetail, WalletHolding } from '../shared/types.ts';

const app = express();
const portArg = process.argv.find((a) => a.startsWith("--port="))?.slice(7);
const PORT = Number(portArg ?? process.env.PORT ?? 8787);

const wrap = (fn: (req: express.Request, res: express.Response) => Promise<unknown>) =>
  (req: express.Request, res: express.Response) => {
    fn(req, res).then((body) => res.json(body)).catch((e) => {
      console.error(req.path, e);
      res.status(502).json({ error: String(e?.message ?? e) });
    });
  };

app.get('/api/meta', wrap(async () => ({
  plan,
  dataSource: plan === 'public' ? 'CoinGecko public API + GeckoTerminal (no key)' : `CoinGecko API (${plan} key)`,
})));

app.get('/api/assets', wrap(async () => {
  const s = await snapshot();
  // Market hours are recomputed per request: the snapshot may be older than a session change.
  return { at: s.at, rows: s.rows.map((r) => ({ ...r, market: statusFor(r.kind) })) };
}));

app.get('/api/assets/:key', wrap(async (req) => {
  const s = await snapshot();
  const found = s.rows.find((r) => r.key === req.params.key);
  if (!found) throw new Error('unknown asset');
  const row = { ...found, market: statusFor(found.kind) };
  let dailyVol = NaN;
  let volSource = 'No Solana pool';
  let closes: { t: number; c: number }[] = [];
  const leg = row.spot[0];
  if (leg) {
    try {
      // 7 days of hourly candles from the main Solana pool, priced in USD for this token.
      const o = await poolOhlcv(leg.pool.address, 'hour', 1, 168, leg.mint);
      const list = [...o.data.attributes.ohlcv_list].sort((a, b) => a[0] - b[0]);
      closes = list.map((c) => ({ t: c[0] * 1000, c: c[4] }));
      dailyVol = realizedDailyVol(closes.map((c) => c.c), 1);
      volSource = `${list.length} hourly candles, ${leg.pool.name} on ${leg.pool.dex}`;
    } catch (e) {
      volSource = `OHLCV unavailable: ${(e as Error).message}`;
    }
  }
  const detail: AssetDetail = {
    row,
    perps: s.perps.get(row.key) ?? [],
    history: historyFor(row.key),
    dailyVol, volSource, closes,
  };
  return detail;
}));

app.get('/api/quote', wrap(async (req) => {
  const mint = String(req.query.mint ?? '');
  const usd = Number(req.query.usd);
  if (!isAddress(mint) || !(usd >= 10 && usd <= 5_000_000)) throw new Error('bad mint or usd (10 to 5,000,000)');
  const s = await snapshot();
  const leg = s.rows.flatMap((r) => r.spot).find((l) => l.mint === mint);
  if (!leg) throw new Error('mint not in universe');
  const decimals = await mintDecimals(mint);
  return roundTrip(mint, decimals, usd, leg.pool.priceUsd);
}));

app.get('/api/wallet/:address', wrap(async (req) => {
  const owner = req.params.address;
  if (!isAddress(owner)) throw new Error('not a Solana address');
  const [balances, s] = await Promise.all([walletBalances(owner), snapshot()]);
  const byMint = new Map(s.rows.flatMap((r) => r.spot.map((l) => [l.mint, { row: r, leg: l }] as const)));
  const holdings: WalletHolding[] = balances
    .filter((b) => byMint.has(b.mint))
    .map((b) => {
      const m = byMint.get(b.mint)!;
      return { mint: b.mint, amount: b.amount, assetKey: m.row.key, symbol: m.leg.symbol, valueUsd: b.amount * (m.leg.pricePerUnit ?? m.leg.pool.priceUsd) };
    })
    .sort((a, b) => (b.valueUsd ?? 0) - (a.valueUsd ?? 0));
  return { owner, holdings, otherTokens: balances.length - holdings.length };
}));

app.get('/api/funding-history', wrap(async (req) => {
  const exchange = String(req.query.exchange ?? '');
  const symbol = String(req.query.symbol ?? '');
  if (!/^[\w.:-]{1,40}$/.test(exchange) || !/^[\w.:/\[\]-]{1,40}$/.test(symbol)) throw new Error('bad exchange or symbol');
  return (await fundingHistory(exchange, symbol)) ?? { points: [], source: null, intervalHours: null };
}));

app.get('/api/matrix', wrap(async () => {
  const s = await snapshot();
  return { at: s.at, ...buildMatrix(s.rows, s.perps) };
}));

app.get('/api/calls', (_req, res) => res.json(callLog.slice(0, 100)));

const dist = resolve('dist');
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(resolve(dist, 'index.html')));
}

app.listen(PORT, () => {
  console.log(`Carry Desk API on http://localhost:${PORT} (CoinGecko plan: ${plan})`);
});

// Warm the cache, then record a snapshot every 10 minutes for funding history.
async function tick() {
  try { record(await snapshot(0)); } catch (e) { console.warn('snapshot failed:', (e as Error).message); }
}
tick();
setInterval(tick, 10 * 60_000);
