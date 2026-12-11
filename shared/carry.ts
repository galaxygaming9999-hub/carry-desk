// Pure math for the carry trade: long the spot token on Solana, short a perp.
// Shared by the server and the browser, and covered by test/carry.test.ts.
// Every rate in this file is a plain fraction (0.01 = 1%) unless the name says Pct or Bps.

export const HOURS_PER_YEAR = 24 * 365;

/** CoinGecko reports funding_rate in percent per the venue's own funding interval. */
export function fundingPerHour(fundingRatePct: number, intervalHours: number): number {
  return fundingRatePct / 100 / intervalHours;
}

/** Simple (not compounded) annual rate, the way venues quote APR. */
export function fundingApr(fundingRatePct: number, intervalHours: number): number {
  return fundingPerHour(fundingRatePct, intervalHours) * HOURS_PER_YEAR;
}

/** Perp price over its index: positive means the perp trades rich. */
export function basis(perpPrice: number, indexPrice: number): number {
  return perpPrice / indexPrice - 1;
}

/** Solana spot price over the reference price: positive means the token trades at a premium. */
export function premium(spotPrice: number, referencePrice: number): number {
  return spotPrice / referencePrice - 1;
}

export function median(xs: number[]): number {
  const v = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return NaN;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

/** Standard normal CDF (Abramowitz-Stegun 7.1.26, error < 1.5e-7). */
export function normCdf(x: number): number {
  const t = 1 / (1 + 0.3275911 * Math.abs(x) / Math.SQRT2);
  const y =
    1 -
    (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t) *
      Math.exp(-(x * x) / 2);
  return x >= 0 ? 0.5 * (1 + y) : 0.5 * (1 - y);
}

/** Daily volatility of log returns from a series of closes sampled every `stepHours`. */
export function realizedDailyVol(closes: number[], stepHours: number): number {
  const r: number[] = [];
  for (let i = 1; i < closes.length; i++) {
    if (closes[i] > 0 && closes[i - 1] > 0) r.push(Math.log(closes[i] / closes[i - 1]));
  }
  if (r.length < 2) return NaN;
  const mean = r.reduce((a, b) => a + b, 0) / r.length;
  const variance = r.reduce((a, b) => a + (b - mean) ** 2, 0) / (r.length - 1);
  return Math.sqrt(variance) * Math.sqrt(24 / stepHours);
}

/**
 * Price rise that liquidates an isolated short at `leverage`, before any top-up.
 * Equity = 1/L of notional; liquidation when the loss leaves only the maintenance margin.
 * For a short, loss on a rise of x is x, and maintenance is mmr * (1 + x):
 *   1/L - x = mmr * (1 + x)  =>  x = (1/L - mmr) / (1 + mmr)
 */
export function shortLiquidationMove(leverage: number, maintenanceMargin: number): number {
  return (1 / leverage - maintenanceMargin) / (1 + maintenanceMargin);
}

/**
 * Probability that the price touches +move at least once within `days`,
 * for driftless geometric Brownian motion with daily vol `dailyVol` (reflection principle).
 */
export function touchProbability(move: number, dailyVol: number, days: number): number {
  if (!(move > 0) || !(dailyVol > 0) || !(days > 0)) return NaN;
  const z = Math.log(1 + move) / (dailyVol * Math.sqrt(days));
  return Math.min(1, 2 * (1 - normCdf(z)));
}

export interface CarryInputs {
  notionalUsd: number;
  holdDays: number;
  /** Percent per venue interval, as CoinGecko reports it. */
  fundingRatePct: number;
  fundingIntervalHours: number;
  /** Round trip on Solana (buy then sell the spot token), as a fraction of notional. */
  spotRoundTripCost: number;
  /** Perp taker fee per side, as a fraction. */
  perpTakerFee: number;
  /** Spot over perp at entry, as a fraction (spot/perp - 1). */
  entrySpread: number;
}

export interface CarryResult {
  fundingUsd: number;
  spotCostUsd: number;
  perpFeesUsd: number;
  /** If the spot/perp gap closes to zero by exit (it costs you if spot was rich). */
  spreadIfClosesUsd: number;
  netIfGapStaysUsd: number;
  netIfGapClosesUsd: number;
  netAprIfGapStays: number;
  netAprIfGapCloses: number;
  /** Days of funding needed to pay the fixed costs, at today's rate. NaN if funding is not positive. */
  breakEvenDays: number;
}

export function carry(i: CarryInputs): CarryResult {
  const perHour = fundingPerHour(i.fundingRatePct, i.fundingIntervalHours);
  // Short perp: positive funding is paid by longs to shorts, so it is income.
  const fundingUsd = i.notionalUsd * perHour * 24 * i.holdDays;
  const spotCostUsd = i.notionalUsd * i.spotRoundTripCost;
  const perpFeesUsd = i.notionalUsd * i.perpTakerFee * 2;
  // Long spot, short perp: PnL from the spread is (exit spread - entry spread) * notional.
  const spreadIfClosesUsd = -i.entrySpread * i.notionalUsd;
  const fixed = spotCostUsd + perpFeesUsd;
  const netIfGapStaysUsd = fundingUsd - fixed;
  const netIfGapClosesUsd = netIfGapStaysUsd + spreadIfClosesUsd;
  const toApr = (usd: number) => (usd / i.notionalUsd) * (365 / i.holdDays);
  const dailyFunding = i.notionalUsd * perHour * 24;
  return {
    fundingUsd,
    spotCostUsd,
    perpFeesUsd,
    spreadIfClosesUsd,
    netIfGapStaysUsd,
    netIfGapClosesUsd,
    netAprIfGapStays: toApr(netIfGapStaysUsd),
    netAprIfGapCloses: toApr(netIfGapClosesUsd),
    breakEvenDays: dailyFunding > 0 ? fixed / dailyFunding : NaN,
  };
}

/** Effective cost of a Jupiter quote against a mid price, as a fraction. Positive = you paid more than mid. */
export function buyCost(usdIn: number, unitsOut: number, midPrice: number): number {
  return usdIn / unitsOut / midPrice - 1;
}
export function sellCost(unitsIn: number, usdOut: number, midPrice: number): number {
  return 1 - usdOut / unitsIn / midPrice;
}
