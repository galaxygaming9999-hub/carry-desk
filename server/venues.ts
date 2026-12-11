import { cachedJson, setPacing } from './http.ts';
import { HOUR } from './coingecko.ts';

// CoinGecko reports funding_rate in percent per the venue's own funding interval, and does not say
// what the interval is. Getting the interval wrong multiplies the APR by up to 24x, so each market
// carries where its interval came from:
//   'venue-api'  read per market from the venue's public API at runtime
//   'checked'    one interval for the whole venue, and CoinGecko's rate was compared with the
//                venue's own settled rate and matched (see README, "Are the numbers right?")
//   'assumed'    not confirmed. Shown, never ranked.
// Checks were run on 2026-12-10/11 against each venue's public API.
export type IntervalSource = 'venue-api' | 'checked' | 'assumed';

export interface Venue {
  id: string;
  /** Default funding interval in hours. */
  intervalHours: number;
  intervalSource: IntervalSource;
  /** Taker fee per side at the base tier, as a fraction. */
  takerFee: number;
  /** Perps that settle on Solana. */
  solana: boolean;
  /**
   * CoinGecko's rate for this venue did not match the venue's own when checked, so even with a known
   * interval the APR cannot be trusted. Markets on it are shown but never ranked.
   */
  rateMismatch?: boolean;
  note?: string;
}

const V = (id: string, intervalHours: number, intervalSource: IntervalSource, takerFeeBps: number, solana = false, extra: Partial<Venue> = {}): Venue =>
  ({ id, intervalHours, intervalSource, takerFee: takerFeeBps / 10_000, solana, ...extra });

const TABLE: Venue[] = [
  // Solana-native perp venues
  V('pacifica', 1, 'checked', 4, true),
  V('phoenix', 1, 'checked', 5, true, { note: 'Hourly funding (fundingIntervalSeconds 3600 on every market)' }),
  V('backpack-futures', 1, 'checked', 5, true, { note: 'Exchange built on Solana; perps are custodial' }),
  V('bulk', 1, 'checked', 5, true, { note: 'Hourly; settled history is spaced 1h' }),
  V('gmx-perpetuals-v2-solana', 1, 'checked', 7, true, {
    note: 'GMX accrues funding every second; CoinGecko shows it per hour. Long and short rates differ, and this is the long rate.',
  }),
  // Other venues
  V('hyperliquid', 1, 'checked', 4.5, false, { note: 'Hourly, including HIP-3 stock perps (xyz:TSLA...)' }),
  V('lighter', 1, 'checked', 0),
  V('dydx_chain', 1, 'checked', 5),
  V('kraken_futures', 1, 'checked', 5),
  V('binance_futures', 8, 'venue-api', 5, false, { note: 'Interval per market from Binance fundingInfo' }),
  V('bybit', 8, 'venue-api', 5.5, false, { note: 'Interval per market from Bybit tickers' }),
  V('bitget_futures', 8, 'venue-api', 6, false, { note: 'Interval per market from Bitget current-fund-rate' }),
  V('kumex', 8, 'venue-api', 6, false, { note: 'Interval per market from KuCoin contracts' }),
  V('gate_futures', 8, 'venue-api', 5, false, { rateMismatch: true }),
  V('mxc_futures', 8, 'venue-api', 2, false, { rateMismatch: true }),
  V('aster', 8, 'venue-api', 4, false, { rateMismatch: true, note: "CoinGecko's Aster rate matched Binance's, not Aster's" }),
  V('okex_swap', 8, 'assumed', 5, false, { note: 'OKX API unreachable when checked' }),
];

const byId = new Map(TABLE.map((v) => [v.id, v]));

export function venue(id: string): Venue {
  return byId.get(id) ?? V(id, 8, 'assumed', 6, false, { note: 'Unknown venue: 8h interval and 0.06% taker assumed' });
}

// ---- per-market intervals from venue APIs ----
// Each reader returns [venue symbol, hours]. `norm` maps CoinGecko's symbol to the venue's.
interface Reader {
  source: string;
  url: string;
  method?: 'GET' | 'POST';
  read: (body: any) => [string, number][];
  norm?: (cgSymbol: string) => string;
}

const READERS: Record<string, Reader> = {
  binance_futures: {
    source: 'binance', url: 'https://fapi.binance.com/fapi/v1/fundingInfo',
    read: (b: { symbol: string; fundingIntervalHours: number }[]) => b.map((r) => [r.symbol, r.fundingIntervalHours]),
  },
  bybit: {
    // api.bybit.com is geo-restricted from some regions; the Hong Kong host serves the same data.
    source: 'bybit', url: process.env.BYBIT_API_URL?.trim() || 'https://api.byhkbit.com/v5/market/tickers?category=linear',
    read: (b: { result: { list: { symbol: string; fundingIntervalHour: string }[] } }) =>
      b.result.list.filter((r) => Number(r.fundingIntervalHour) > 0).map((r) => [r.symbol, Number(r.fundingIntervalHour)]),
  },
  bitget_futures: {
    source: 'bitget', url: 'https://api.bitget.com/api/v2/mix/market/current-fund-rate?productType=usdt-futures',
    read: (b: { data: { symbol: string; fundingRateInterval: string }[] }) => b.data.map((r) => [r.symbol, Number(r.fundingRateInterval)]),
    norm: (s) => s.replace(/_(UMCBL|CMCBL|DMCBL)$/, ''),
  },
  kumex: {
    source: 'kucoin', url: 'https://api-futures.kucoin.com/api/v1/contracts/active',
    read: (b: { data: { symbol: string; fundingRateGranularity: number | null }[] }) =>
      b.data.filter((r) => r.fundingRateGranularity).map((r) => [r.symbol, r.fundingRateGranularity! / 3_600_000]),
  },
  gate_futures: {
    source: 'gate', url: 'https://api.gateio.ws/api/v4/futures/usdt/contracts',
    read: (b: { name: string; funding_interval: number }[]) => b.map((r) => [r.name, r.funding_interval / 3600]),
  },
  mxc_futures: {
    source: 'mexc', url: 'https://contract.mexc.com/api/v1/contract/funding_rate',
    read: (b: { data: { symbol: string; collectCycle: number }[] }) => b.data.map((r) => [r.symbol, r.collectCycle]),
  },
  aster: {
    source: 'aster', url: 'https://fapi.asterdex.com/fapi/v1/fundingInfo',
    read: (b: { symbol: string; fundingIntervalHours: number }[]) => b.map((r) => [r.symbol, r.fundingIntervalHours]),
    norm: (s) => s.replace(/[-_]/g, ''),
  },
};
for (const r of Object.values(READERS)) setPacing(r.source, 500);

const intervals = new Map<string, Map<string, number>>();

/** Refresh every per-market interval table. A venue that fails keeps its last table; with none, its markets are 'assumed'. */
export async function refreshIntervals() {
  await Promise.all(Object.entries(READERS).map(async ([id, r]) => {
    try {
      const body = await cachedJson<unknown>({ source: r.source, url: r.url, logPath: new URL(r.url).pathname, ttlMs: 6 * HOUR });
      const rows = r.read(body).filter(([, h]) => Number.isFinite(h) && h > 0 && h <= 24);
      if (rows.length) intervals.set(id, new Map(rows));
    } catch {
      /* keep the last table */
    }
  }));
}
/** @deprecated kept for callers; refreshes every venue now. */
export const refreshBinanceIntervals = refreshIntervals;

/** Interval for one market, and whether it is trustworthy. */
export function intervalFor(exchangeId: string, symbol: string): { hours: number; source: IntervalSource } {
  const v = venue(exchangeId);
  const reader = READERS[exchangeId];
  if (reader) {
    const table = intervals.get(exchangeId);
    if (!table) return { hours: v.intervalHours, source: 'assumed' };
    const h = table.get(reader.norm ? reader.norm(symbol) : symbol);
    if (h) return { hours: h, source: 'venue-api' };
    // Binance lists only markets with a non-default interval; anything absent is the 8h default.
    if (exchangeId === 'binance_futures') return { hours: 8, source: 'venue-api' };
    return { hours: v.intervalHours, source: 'assumed' };
  }
  return { hours: v.intervalHours, source: v.intervalSource };
}

/** For tests: install a table without the network. */
export function _setIntervals(exchangeId: string, rows: [string, number][]) {
  intervals.set(exchangeId, new Map(rows));
}
