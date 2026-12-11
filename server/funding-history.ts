import { cachedJson, setPacing } from './http.ts';
import { intervalFor } from './venues.ts';

// CoinGecko serves the current funding rate only. For venues with a public history endpoint we
// read the last 7 days of settled funding straight from the venue, so the risk panel can show how
// stable the rate has actually been. Every rate here is a fraction per funding interval.

setPacing('hyperliquid', 300);
setPacing('pacifica', 300);
setPacing('backpack', 300);

export interface FundingPoint { t: number; apr: number }
export interface FundingHistory { points: FundingPoint[]; source: string; intervalHours: number }

const DAY = 86_400_000;
const TTL = 20 * 60_000;
const hourBucket = () => Math.floor(Date.now() / 3_600_000) * 3_600_000; // stable cache key per hour

type Fetcher = (symbol: string) => Promise<{ t: number; rate: number }[] | null>;

const fetchers: Record<string, Fetcher> = {
  hyperliquid: async (symbol) => {
    // CoinGecko "SOL-USD" -> "SOL"; HIP-3 "XYZ:TSLA-USD" -> "xyz:TSLA"
    const base = symbol.replace(/-USDC?$/, '');
    const coin = base.includes(':') ? `${base.split(':')[0].toLowerCase()}:${base.split(':')[1]}` : base;
    const rows = await cachedJson<{ time: number; fundingRate: string }[]>({
      source: 'hyperliquid', url: 'https://api.hyperliquid.xyz/info', method: 'POST', ttlMs: TTL,
      body: { type: 'fundingHistory', coin, startTime: hourBucket() - 7 * DAY }, logPath: `fundingHistory ${coin}`,
    });
    return rows.map((r) => ({ t: r.time, rate: Number(r.fundingRate) }));
  },
  binance_futures: async (symbol) => {
    if (!/USDT$|USDC$/.test(symbol)) return null; // coin-margined markets live on another API
    const rows = await cachedJson<{ fundingTime: number; fundingRate: string }[]>({
      source: 'binance', ttlMs: TTL, logPath: `/fapi/v1/fundingRate ${symbol}`,
      url: `https://fapi.binance.com/fapi/v1/fundingRate?symbol=${symbol}&startTime=${hourBucket() - 7 * DAY}&limit=1000`,
    });
    return rows.map((r) => ({ t: r.fundingTime, rate: Number(r.fundingRate) }));
  },
  pacifica: async (symbol) => {
    const coin = symbol.split('-PERP')[0];
    const r = await cachedJson<{ data: { created_at: number; funding_rate: string }[] }>({
      source: 'pacifica', ttlMs: TTL, logPath: `/funding_rate/history ${coin}`,
      url: `https://api.pacifica.fi/api/v1/funding_rate/history?symbol=${coin}&limit=168`,
    });
    return r.data.map((x) => ({ t: x.created_at, rate: Number(x.funding_rate) }));
  },
  'backpack-futures': async (symbol) => {
    const rows = await cachedJson<{ intervalEndTimestamp: string; fundingRate: string }[]>({
      source: 'backpack', ttlMs: TTL, logPath: `/fundingRates ${symbol}`,
      url: `https://api.backpack.exchange/api/v1/fundingRates?symbol=${symbol}&limit=168`,
    });
    return rows.map((x) => ({ t: Date.parse(x.intervalEndTimestamp + 'Z'), rate: Number(x.fundingRate) }));
  },
};

const NAMES: Record<string, string> = {
  hyperliquid: 'Hyperliquid API', binance_futures: 'Binance API', pacifica: 'Pacifica API', 'backpack-futures': 'Backpack API',
};

export async function fundingHistory(exchangeId: string, symbol: string): Promise<FundingHistory | null> {
  const f = fetchers[exchangeId];
  if (!f) return null;
  const rows = await f(symbol);
  if (!rows) return null;
  const { hours } = intervalFor(exchangeId, symbol);
  const since = Date.now() - 7 * DAY;
  const points = rows
    .filter((r) => r.t >= since && Number.isFinite(r.rate))
    .sort((a, b) => a.t - b.t)
    .map((r) => ({ t: r.t, apr: (r.rate / hours) * 24 * 365 }));
  return { points, source: NAMES[exchangeId], intervalHours: hours };
}

export const historySupported = (exchangeId: string) => exchangeId in fetchers;
