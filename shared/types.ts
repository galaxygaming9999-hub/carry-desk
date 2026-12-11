import type { MarketStatus } from './market-hours.ts';

export type IntervalSource = 'venue-api' | 'checked' | 'assumed';

export interface PerpRow {
  exchangeId: string;
  market: string;
  symbol: string;
  price: number;
  index: number;
  /** price / index - 1 (computed here, not CoinGecko's `basis` field). */
  basis: number;
  fundingRatePct: number;
  intervalHours: number;
  intervalSource: IntervalSource;
  apr: number;
  openInterestUsd: number;
  volume24hUsd: number;
  takerFee: number;
  solana: boolean;
  lastTradedAt: number;
  /** Liquid, fresh, sane price, and a known funding interval. */
  rankable: boolean;
  flags: string[];
}

export interface SpotPool {
  address: string;
  name: string;
  dex: string;
  priceUsd: number;
  reserveUsd: number;
  volume24hUsd: number;
  tokenIsBase: boolean;
}

export interface SpotLeg {
  mint: string;
  symbol: string;
  name: string;
  issuer?: string;
  coinId?: string;
  pool: SpotPool;
  /** Pool price per share: pool price over the multiplier. Equals pool.priceUsd for plain tokens. */
  pricePerUnit: number;
  /** Shares one token stands for (Token-2022 ScaledUiAmount). Undefined when the chain could not be read. */
  multiplier?: number;
  pendingMultiplier?: { multiplier: number; at: number };
  transferFeeBps?: number;
  /** pricePerUnit over the reference price, minus 1 */
  premium: number;
}

export interface BestVenue { exchangeId: string; market: string; apr: number; solana: boolean; /** Hours between funding payments (absent in snapshots saved before it was added). */ intervalHours?: number }

export interface AssetRow {
  key: string;
  kind: 'crypto' | 'stock' | 'etf' | 'commodity';
  symbol: string;
  name: string;
  image?: string;
  market: MarketStatus;
  referencePrice: number;
  referenceSource: string;
  spot: SpotLeg[];
  perpCount: number;
  rankableCount: number;
  totalOiUsd: number;
  oiWeightedApr: number;
  medianApr: number;
  best?: BestVenue;
  bestSolana?: BestVenue;
}

export interface Snapshot {
  t: number;
  oiWeightedApr: number;
  premium?: number;
  venues: Record<string, number>; // exchangeId -> apr
}

export interface AssetDetail {
  row: AssetRow;
  perps: PerpRow[];
  history: Snapshot[];
  /** Daily vol of the main Solana pool, from hourly CoinGecko OHLCV. */
  dailyVol: number;
  volSource: string;
  closes: { t: number; c: number }[];
}

export interface QuoteResult {
  mint: string;
  usd: number;
  units: number;
  buyCost: number;
  sellCost: number;
  roundTrip: number;
  midPrice: number;
  route: string[];
  priceImpactPct: number;
}

export interface WalletHolding {
  mint: string;
  amount: number;
  assetKey?: string;
  symbol?: string;
  valueUsd?: number;
}
