import { cachedJson, setPacing } from './http.ts';
import { HOUR } from './coingecko.ts';

// CoinGecko reports funding_rate in percent per the venue's own funding interval, and does not say
// what the interval is. Getting the interval wrong multiplies the APR by up to 8x, so each venue
// carries where its interval came from:
//   'venue-api'  read per market from the venue's public API at runtime
//   'checked'    we compared CoinGecko's rate with the venue's API and the interval matched
//   'assumed'    the venue's documented default; not checked by this app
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
  note?: string;
}

const V = (id: string, intervalHours: number, intervalSource: IntervalSource, takerFeeBps: number, solana = false, note?: string): Venue =>
  ({ id, intervalHours, intervalSource, takerFee: takerFeeBps / 10_000, solana, note });

const TABLE: Venue[] = [
  // Solana-native perp venues
  V('pacifica', 1, 'checked', 4, true),
  V('phoenix', 1, 'assumed', 5, true),
  V('backpack-futures', 1, 'checked', 5, true, 'Exchange built on Solana; perps are custodial'),
  V('bulk', 1, 'assumed', 5, true),
  V('gmx-perpetuals-v2-solana', 1, 'assumed', 7, true, 'GMX charges funding continuously; rate shown per hour'),
  // Large venues
  V('hyperliquid', 1, 'checked', 4.5),
  V('binance_futures', 8, 'venue-api', 5, false, 'Interval per market from Binance fundingInfo (1h, 4h or 8h)'),
  V('bybit', 8, 'assumed', 5.5),
  V('okex_swap', 8, 'assumed', 5),
  V('bitget_futures', 8, 'assumed', 6),
  V('gate_futures', 8, 'assumed', 5),
  V('kumex', 8, 'assumed', 6),
  V('mxc_futures', 8, 'assumed', 2),
  V('dydx_chain', 1, 'assumed', 5),
  V('lighter', 1, 'assumed', 0),
  V('kraken_futures', 1, 'assumed', 5),
  V('aster', 8, 'assumed', 4),
];

const byId = new Map(TABLE.map((v) => [v.id, v]));

export function venue(id: string): Venue {
  return byId.get(id) ?? V(id, 8, 'assumed', 6, false, 'Unknown venue: 8h interval and 0.06% taker assumed');
}

// ---- Binance: per-symbol intervals ----
setPacing('binance', 500);
let binanceIntervals = new Map<string, number>();
export async function refreshBinanceIntervals() {
  try {
    const rows = await cachedJson<{ symbol: string; fundingIntervalHours: number }[]>({
      source: 'binance', url: 'https://fapi.binance.com/fapi/v1/fundingInfo', logPath: '/fapi/v1/fundingInfo', ttlMs: 6 * HOUR,
    });
    binanceIntervals = new Map(rows.map((r) => [r.symbol, r.fundingIntervalHours]));
  } catch {
    /* keep the last map; markets fall back to 8h and are flagged */
  }
}

/** Interval for one market, and whether it is trustworthy. */
export function intervalFor(exchangeId: string, symbol: string): { hours: number; source: IntervalSource } {
  const v = venue(exchangeId);
  if (exchangeId === 'binance_futures') {
    const h = binanceIntervals.get(symbol);
    if (h) return { hours: h, source: 'venue-api' };
    // Binance lists every market with a non-default interval; absent means the 8h default,
    // but only if the list loaded at all.
    return binanceIntervals.size ? { hours: 8, source: 'venue-api' } : { hours: 8, source: 'assumed' };
  }
  return { hours: v.intervalHours, source: v.intervalSource };
}
