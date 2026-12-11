import { cachedJson } from './http.ts';
import { contractMultiplier } from './markets.ts';
import type { PerpRow } from '../shared/types.ts';

// Hourly perp prices for the backtest, per one token. Binance mark-price klines and Hyperliquid
// candles are public and verified (2026-12-11). Other venues publish no keyless candles we use, so
// the backtest marks their short with the Binance or Hyperliquid price of the same asset and says so.

const DAY = 86_400_000;
const TTL = 20 * 60_000;
const hourBucket = () => Math.floor(Date.now() / 3_600_000) * 3_600_000;

export interface PerpCandles { points: { t: number; v: number }[]; source: string; proxy: boolean }

async function binance(symbol: string): Promise<{ t: number; v: number }[] | null> {
  if (!/USDT$|USDC$/.test(symbol)) return null;
  const rows = await cachedJson<(string | number)[][]>({
    source: 'binance', ttlMs: TTL, logPath: `/fapi/v1/markPriceKlines ${symbol}`,
    url: `https://fapi.binance.com/fapi/v1/markPriceKlines?symbol=${symbol}&interval=1h&limit=168`,
  });
  const k = contractMultiplier(symbol);
  return rows.map((r) => ({ t: Number(r[0]), v: Number(r[4]) / k }));
}

async function hyperliquid(symbol: string): Promise<{ t: number; v: number }[] | null> {
  const base = symbol.replace(/-USDC?$/, '');
  const coin = base.includes(':') ? `${base.split(':')[0].toLowerCase()}:${base.split(':')[1]}` : base;
  const now = hourBucket();
  const rows = await cachedJson<{ t: number; c: string }[]>({
    source: 'hyperliquid', url: 'https://api.hyperliquid.xyz/info', method: 'POST', ttlMs: TTL, logPath: `candleSnapshot ${coin}`,
    body: { type: 'candleSnapshot', req: { coin, interval: '1h', startTime: now - 7 * DAY, endTime: now } },
  });
  const k = contractMultiplier(coin.split(':').pop() ?? coin);
  return rows.map((r) => ({ t: r.t, v: Number(r.c) / k }));
}

const DIRECT: Record<string, (s: string) => Promise<{ t: number; v: number }[] | null>> = {
  binance_futures: binance,
  hyperliquid,
};
const NAMES: Record<string, string> = { binance_futures: 'Binance mark price', hyperliquid: 'Hyperliquid' };

/** Candles for the chosen perp, or for the deepest Binance/Hyperliquid market of the same asset. */
export async function perpCandles(perp: PerpRow, siblings: PerpRow[]): Promise<PerpCandles | null> {
  const direct = DIRECT[perp.exchangeId];
  if (direct) {
    const pts = await direct(perp.symbol).catch(() => null);
    if (pts?.length) return { points: pts, source: `${NAMES[perp.exchangeId]} ${perp.symbol}`, proxy: false };
  }
  const usable = siblings
    .filter((p) => DIRECT[p.exchangeId] && !p.flags.some((f) => f === 'unit mismatch' || f === 'coin-margined' || f === 'stale'))
    .sort((a, b) => b.openInterestUsd - a.openInterestUsd);
  for (const p of usable) {
    const pts = await DIRECT[p.exchangeId](p.symbol).catch(() => null);
    if (pts?.length) return { points: pts, source: `${NAMES[p.exchangeId]} ${p.symbol}, used as a proxy for ${perp.market}`, proxy: true };
  }
  return null;
}
