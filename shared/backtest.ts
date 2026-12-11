// Replay the carry trade over past hourly data. Pure function, tested in test/backtest.test.ts.
//
// Position: long `sizeUsd` of the Solana token at the first hour, short the same number of
// tokens on the perp. Each hour we mark both legs and add the funding that settled in that hour.

export interface Pt { t: number; v: number }

export interface BacktestInput {
  sizeUsd: number;
  /** Hourly close of the Solana spot token (USD). */
  spot: Pt[];
  /** Hourly close of the perp (or its mark price), USD per token. */
  perp: Pt[];
  /** Settled funding: rate as a fraction of notional for that settlement (positive = shorts receive). */
  funding: Pt[];
  /** Round-trip Solana swap cost as a fraction (buy + sell). */
  spotRoundTrip: number;
  /** Perp taker fee per side as a fraction. */
  perpTaker: number;
}

export interface BacktestStep {
  t: number;
  spotPnl: number;
  perpPnl: number;
  funding: number;
  costs: number;
  total: number;
  /** spot / perp − 1 at this hour */
  gap: number;
}

export interface BacktestResult {
  steps: BacktestStep[];
  start: number;
  end: number;
  hours: number;
  settlements: number;
  fundingUsd: number;
  hedgePnlUsd: number;
  costsUsd: number;
  totalUsd: number;
  /** Annualized on sizeUsd, simple. */
  apr: number;
  /** Largest fall of `total` from a previous high. */
  maxDrawdownUsd: number;
  worstGap: number;
  bestGap: number;
}

const HOUR = 3_600_000;
const hourOf = (t: number) => Math.floor(t / HOUR) * HOUR;

/**
 * Align spot and perp on the hours both have; carry the last spot value across hours the pool
 * did not trade (GeckoTerminal leaves gaps). Returns null with fewer than 2 aligned hours.
 */
export function backtest(inp: BacktestInput): BacktestResult | null {
  const perpBy = new Map(inp.perp.map((p) => [hourOf(p.t), p.v]));
  const spotSorted = [...inp.spot].sort((a, b) => a.t - b.t);
  if (!spotSorted.length || !perpBy.size) return null;

  const hours = [...perpBy.keys()].sort((a, b) => a - b).filter((h) => h >= hourOf(spotSorted[0].t));
  const series: { t: number; s: number; p: number }[] = [];
  let i = 0;
  let lastSpot: number | undefined;
  for (const h of hours) {
    while (i < spotSorted.length && hourOf(spotSorted[i].t) <= h) lastSpot = spotSorted[i++].v;
    const p = perpBy.get(h)!;
    if (lastSpot && lastSpot > 0 && p > 0) series.push({ t: h, s: lastSpot, p });
  }
  if (series.length < 2) return null;

  const s0 = series[0].s;
  const p0 = series[0].p;
  const tokens = inp.sizeUsd / s0;
  const perpNotional0 = tokens * p0;
  const entryCost = inp.sizeUsd * inp.spotRoundTrip / 2 + perpNotional0 * inp.perpTaker;
  const funding = [...inp.funding].filter((f) => f.t > series[0].t && f.t <= series[series.length - 1].t).sort((a, b) => a.t - b.t);

  const steps: BacktestStep[] = [];
  let fi = 0;
  let fundingUsd = 0;
  let settlements = 0;
  let peak = -Infinity;
  let maxDd = 0;
  let worstGap = Infinity;
  let bestGap = -Infinity;
  for (let k = 0; k < series.length; k++) {
    const { t, s, p } = series[k];
    // funding settles on the perp's notional at the time (tokens x price)
    while (fi < funding.length && funding[fi].t <= t) {
      fundingUsd += funding[fi].v * tokens * p;
      settlements++;
      fi++;
    }
    const last = k === series.length - 1;
    const exitCost = last ? tokens * s * inp.spotRoundTrip / 2 + tokens * p * inp.perpTaker : 0;
    const spotPnl = tokens * (s - s0);
    const perpPnl = -tokens * (p - p0);
    const costs = entryCost + exitCost;
    const total = spotPnl + perpPnl + fundingUsd - costs;
    const gap = s / p - 1;
    worstGap = Math.min(worstGap, gap);
    bestGap = Math.max(bestGap, gap);
    peak = Math.max(peak, total);
    maxDd = Math.max(maxDd, peak - total);
    steps.push({ t, spotPnl, perpPnl, funding: fundingUsd, costs, total, gap });
  }
  const end = steps[steps.length - 1];
  const span = (end.t - steps[0].t) / HOUR;
  return {
    steps, start: steps[0].t, end: end.t, hours: span, settlements,
    fundingUsd, hedgePnlUsd: end.spotPnl + end.perpPnl, costsUsd: end.costs, totalUsd: end.total,
    apr: span > 0 ? (end.total / inp.sizeUsd) * (8760 / span) : 0,
    maxDrawdownUsd: maxDd, worstGap, bestGap,
  };
}
