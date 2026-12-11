import { cachedJson, setPacing } from './http.ts';
import { intervalFor } from './venues.ts';

// CoinGecko serves the current funding rate only. For venues with a public history endpoint we
// read the last 7 days of settled funding straight from the venue, so the risk panel can show how
// stable the rate has actually been. Every rate here is a fraction per funding interval.

setPacing('hyperliquid', 300);
setPacing('pacifica', 300);
setPacing('backpack', 300);
for (const src of ['phoenix', 'bulk', 'dydx', 'kraken', 'bitget', 'kucoin', 'bybit', 'gate', 'aster', 'mexc']) setPacing(src, 400);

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
  // Venues below verified 2026-12-10/11; units noted per venue.
  phoenix: async (symbol) => {
    const coin = symbol.replace(/-PERP$|-USD$/, '');
    const now = hourBucket();
    const rows = await cachedJson<{ rates: { timestamp: number; fundingRatePercentage: string }[] }>({
      source: 'phoenix', ttlMs: TTL, logPath: `/v1/funding/${coin}/rates`,
      url: `https://perp-api.phoenix.trade/v1/funding/${coin}/rates?startTime=${now - 7 * DAY}&endTime=${now}&limit=500`,
    });
    const list = rows.rates;
    // percent per hour; timestamps in seconds
    return list.map((r) => ({ t: r.timestamp * 1000, rate: Number(r.fundingRatePercentage) / 100 }));
  },
  bulk: async (symbol) => {
    const from = new Date(hourBucket() - 7 * DAY).toISOString();
    const rows = await cachedJson<{ rates: { observedAt: string; fundingRate: number }[] }>({
      source: 'bulk', ttlMs: TTL, logPath: `/v1/markets/${symbol}/funding-rates`,
      url: `https://portfolio-api.bulk.trade/v1/markets/${symbol}/funding-rates?from=${encodeURIComponent(from)}&limit=10000`,
    });
    const list = rows.rates;
    return list.map((r) => ({ t: Date.parse(r.observedAt), rate: Number(r.fundingRate) }));
  },
  dydx_chain: async (symbol) => {
    const r = await cachedJson<{ historicalFunding: { rate: string; effectiveAt: string }[] }>({
      source: 'dydx', ttlMs: TTL, logPath: `/v4/historicalFunding/${symbol}`,
      url: `https://indexer.dydx.trade/v4/historicalFunding/${symbol}?limit=168`,
    });
    return r.historicalFunding.map((x) => ({ t: Date.parse(x.effectiveAt), rate: Number(x.rate) }));
  },
  kraken_futures: async (symbol) => {
    // fundingRate is USD per contract; relativeFundingRate is the fraction per hour. No time filter: slice.
    const r = await cachedJson<{ rates: { timestamp: string; relativeFundingRate: number }[] }>({
      source: 'kraken', ttlMs: TTL, logPath: `/historicalfundingrates ${symbol}`,
      url: `https://futures.kraken.com/derivatives/api/v4/historicalfundingrates?symbol=${symbol}`,
    });
    return r.rates.slice(-200).map((x) => ({ t: Date.parse(x.timestamp), rate: x.relativeFundingRate }));
  },
  bitget_futures: async (symbol) => {
    const sym = symbol.replace(/_(UMCBL|CMCBL|DMCBL)$/, '');
    if (!/USDT$/.test(sym)) return null;
    const r = await cachedJson<{ data: { fundingRate: string; fundingTime: string }[] }>({
      source: 'bitget', ttlMs: TTL, logPath: `history-fund-rate ${sym}`,
      url: `https://api.bitget.com/api/v2/mix/market/history-fund-rate?symbol=${sym}&productType=usdt-futures&pageSize=100`,
    });
    return r.data.map((x) => ({ t: Number(x.fundingTime), rate: Number(x.fundingRate) }));
  },
  kumex: async (symbol) => {
    const now = hourBucket();
    const r = await cachedJson<{ data: { fundingRate: number; timepoint: number }[] }>({
      source: 'kucoin', ttlMs: TTL, logPath: `/contract/funding-rates ${symbol}`,
      url: `https://api-futures.kucoin.com/api/v1/contract/funding-rates?symbol=${symbol}&from=${now - 7 * DAY}&to=${now}`,
    });
    return r.data.map((x) => ({ t: x.timepoint, rate: x.fundingRate }));
  },
  bybit: async (symbol) => {
    const now = hourBucket();
    const host = (process.env.BYBIT_API_URL?.trim() || 'https://api.byhkbit.com').replace(/\/v5.*$/, '');
    const r = await cachedJson<{ result: { list: { fundingRate: string; fundingRateTimestamp: string }[] } }>({
      source: 'bybit', ttlMs: TTL, logPath: `/v5/market/funding/history ${symbol}`,
      url: `${host}/v5/market/funding/history?category=linear&symbol=${symbol}&startTime=${now - 7 * DAY}&endTime=${now}&limit=200`,
    });
    return r.result.list.map((x) => ({ t: Number(x.fundingRateTimestamp), rate: Number(x.fundingRate) }));
  },
  gate_futures: async (symbol) => {
    const now = Math.floor(hourBucket() / 1000);
    const rows = await cachedJson<{ r: string; t: number }[]>({
      source: 'gate', ttlMs: TTL, logPath: `/futures/usdt/funding_rate ${symbol}`,
      url: `https://api.gateio.ws/api/v4/futures/usdt/funding_rate?contract=${symbol}&from=${now - 7 * 86400}&to=${now}&limit=1000`,
    });
    return rows.map((x) => ({ t: x.t * 1000, rate: Number(x.r) }));
  },
  aster: async (symbol) => {
    const sym = symbol.replace(/[-_]/g, '');
    const rows = await cachedJson<{ fundingTime: number; fundingRate: string }[]>({
      source: 'aster', ttlMs: TTL, logPath: `/fapi/v1/fundingRate ${sym}`,
      url: `https://fapi.asterdex.com/fapi/v1/fundingRate?symbol=${sym}&startTime=${hourBucket() - 7 * DAY}&limit=1000`,
    });
    return rows.map((x) => ({ t: x.fundingTime, rate: Number(x.fundingRate) }));
  },
  mxc_futures: async (symbol) => {
    const r = await cachedJson<{ data: { resultList: { fundingRate: number; settleTime: number }[] } }>({
      source: 'mexc', ttlMs: TTL, logPath: `/funding_rate/history ${symbol}`,
      url: `https://contract.mexc.com/api/v1/contract/funding_rate/history?symbol=${symbol}&page_num=1&page_size=100`,
    });
    return r.data.resultList.map((x) => ({ t: x.settleTime, rate: x.fundingRate }));
  },
};

const NAMES: Record<string, string> = {
  hyperliquid: 'Hyperliquid API', binance_futures: 'Binance API', pacifica: 'Pacifica API', 'backpack-futures': 'Backpack API',
  phoenix: 'Phoenix API', bulk: 'BULK API', dydx_chain: 'dYdX indexer', kraken_futures: 'Kraken Futures API', bitget_futures: 'Bitget API',
  kumex: 'KuCoin Futures API', bybit: 'Bybit API', gate_futures: 'Gate API', aster: 'Aster API', mxc_futures: 'MEXC API',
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
