// Funding map (asset x venue) and cross-venue funding spreads. Pure functions, tested in test/matrix.test.ts.
import type { AssetRow, PerpRow, IntervalSource } from './types.ts';

export interface Cell {
  exchangeId: string;
  market: string;
  symbol: string;
  apr: number;
  fundingRatePct: number;
  intervalHours: number;
  intervalSource: IntervalSource;
  openInterestUsd: number;
  takerFee: number;
  solana: boolean;
  rankable: boolean;
  flags: string[];
}

export interface MatrixRow { key: string; symbol: string; name: string; kind: AssetRow['kind']; cells: Record<string, Cell> }
export interface VenueCol { exchangeId: string; market: string; solana: boolean; totalOiUsd: number; assets: number; intervalSource: IntervalSource }
export interface Matrix { venues: VenueCol[]; rows: MatrixRow[] }

/** Flags that make a market unusable for a hedge at all (as opposed to "not ranked"). */
const BROKEN = new Set(['unit mismatch', 'price far from index', 'stale', 'coin-margined']);

/**
 * One cell per (asset, venue): the venue's market with the most open interest among the usable ones.
 * Venues: the `maxVenues` largest by open interest across the universe, plus every Solana venue.
 */
export function buildMatrix(rows: AssetRow[], perps: Map<string, PerpRow[]> | Record<string, PerpRow[]>, maxVenues = 14): Matrix {
  const get = (k: string) => (perps instanceof Map ? perps.get(k) : perps[k]) ?? [];
  const venueAgg = new Map<string, VenueCol>();
  const out: MatrixRow[] = [];

  for (const r of rows) {
    const cells: Record<string, Cell> = {};
    for (const p of get(r.key)) {
      if (p.flags.some((f) => BROKEN.has(f))) continue;
      const prev = cells[p.exchangeId];
      if (prev && prev.openInterestUsd >= p.openInterestUsd) continue;
      cells[p.exchangeId] = {
        exchangeId: p.exchangeId, market: p.market, symbol: p.symbol, apr: p.apr, fundingRatePct: p.fundingRatePct,
        intervalHours: p.intervalHours, intervalSource: p.intervalSource, openInterestUsd: p.openInterestUsd,
        takerFee: p.takerFee, solana: p.solana, rankable: p.rankable, flags: p.flags,
      };
    }
    for (const c of Object.values(cells)) {
      const v = venueAgg.get(c.exchangeId) ?? { exchangeId: c.exchangeId, market: c.market, solana: c.solana, totalOiUsd: 0, assets: 0, intervalSource: c.intervalSource };
      v.totalOiUsd += c.openInterestUsd;
      v.assets += 1;
      if (c.intervalSource !== 'assumed') v.intervalSource = c.intervalSource;
      venueAgg.set(c.exchangeId, v);
    }
    out.push({ key: r.key, symbol: r.symbol, name: r.name, kind: r.kind, cells });
  }

  const all = [...venueAgg.values()].sort((a, b) => b.totalOiUsd - a.totalOiUsd);
  const top = all.filter((v) => !v.solana).slice(0, maxVenues);
  const sol = all.filter((v) => v.solana);
  const venues = [...top, ...sol].sort((a, b) => Number(b.solana) - Number(a.solana) || b.totalOiUsd - a.totalOiUsd);
  const keep = new Set(venues.map((v) => v.exchangeId));
  for (const r of out) for (const k of Object.keys(r.cells)) if (!keep.has(k)) delete r.cells[k];
  return { venues, rows: out };
}

export interface Spread {
  key: string;
  symbol: string;
  kind: AssetRow['kind'];
  /** Short here: the venue that pays the most to shorts. */
  short: Cell;
  /** Long here: the venue that charges longs the least (or pays them). */
  long: Cell;
  spreadApr: number;
  /** Open and close on both venues. */
  feesFraction: number;
  /** Days for the spread to pay the fees at today's rates. */
  breakEvenDays: number;
  solanaLeg: boolean;
}

/**
 * Cross-venue funding spread: short the perp where funding is highest, long it where lowest.
 * No spot leg, so no premium risk, but two venues and two margin accounts.
 * Only ranked markets (liquid, known funding interval) are used, since both legs need a correct APR.
 */
export function spreads(m: Matrix, minOiUsd = 250_000): Spread[] {
  const out: Spread[] = [];
  for (const r of m.rows) {
    const cells = Object.values(r.cells).filter((c) => c.rankable && c.openInterestUsd >= minOiUsd);
    if (cells.length < 2) continue;
    const byApr = [...cells].sort((a, b) => b.apr - a.apr);
    const short = byApr[0];
    const long = byApr[byApr.length - 1];
    const spreadApr = short.apr - long.apr;
    if (!(spreadApr > 0)) continue;
    const feesFraction = 2 * (short.takerFee + long.takerFee);
    out.push({
      key: r.key, symbol: r.symbol, kind: r.kind, short, long, spreadApr, feesFraction,
      breakEvenDays: (feesFraction / spreadApr) * 365,
      solanaLeg: short.solana || long.solana,
    });
  }
  return out.sort((a, b) => b.spreadApr - a.spreadApr);
}
