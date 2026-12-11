import { readFileSync, writeFileSync, mkdirSync, renameSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { perpTickers, simplePrice, tokensMulti, poolsMulti, type DerivTicker, type OnchainPool } from './coingecko.ts';
import { loadUniverse, type Asset } from './universe.ts';
import { intervalFor, venue, refreshBinanceIntervals, type IntervalSource } from './venues.ts';
import { basis, fundingApr, median, premium } from '../shared/carry.ts';
import { statusFor, type MarketStatus } from '../shared/market-hours.ts';
import type { PerpRow, SpotPool, AssetRow, Snapshot } from '../shared/types.ts';
import { mintFactsMany } from './solana.ts';
import type { MintFacts } from '../shared/token2022.ts';

export type { PerpRow, SpotPool, AssetRow, Snapshot };

/** Rows below this open interest are shown but never picked as "best". */
export const MIN_OI_USD = 250_000;
const MAX_ABS_BASIS = 0.05;
// Deep pools that the top_pools list can miss (it ranks by its own criteria). Added to the candidates.
const EXTRA_POOLS = [
  '58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2', // SOL / USDC, Raydium
];
const MAJOR_QUOTES = new Set([
  'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', // USDC
  'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', // USDT
  'So11111111111111111111111111111111111111112',  // wSOL
]);
const MAX_AGE_S = 2 * 3600;

function perpRow(t: DerivTicker, nowS: number): PerpRow | undefined {
  if (t.funding_rate == null || !Number.isFinite(t.funding_rate)) return undefined;
  // Normalize to one token so prices compare with the Solana spot price.
  const mult = contractMultiplier(t.symbol);
  const price = Number(t.price) / mult;
  const idx = (t.index ?? NaN) / mult;
  const b = idx > 0 && price > 0 ? basis(price, idx) : NaN;
  const { hours, source } = intervalFor(t.exchange_id, t.symbol);
  const v = venue(t.exchange_id);
  const oi = t.open_interest ?? 0;
  const flags: string[] = [];
  if (Number.isFinite(b) && Math.abs(b) > MAX_ABS_BASIS) flags.push('price far from index');
  if (nowS - t.last_traded_at > MAX_AGE_S) flags.push('stale');
  if (oi < MIN_OI_USD) flags.push('thin');
  // Binance coin-margined (inverse) perps: PnL is in the coin, so a 1:1 hedge with spot does not hold.
  if (t.exchange_id === 'binance_futures' && /USD_PERP$/.test(t.symbol)) flags.push('coin-margined');
  if (source === 'assumed') flags.push('interval assumed');
  if (venue(t.exchange_id).rateMismatch) flags.push('rate unconfirmed');
  return {
    exchangeId: t.exchange_id, market: t.market, symbol: t.symbol,
    price, index: idx, basis: b,
    fundingRatePct: t.funding_rate, intervalHours: hours, intervalSource: source,
    apr: fundingApr(t.funding_rate, hours),
    openInterestUsd: oi, volume24hUsd: t.volume_24h ?? 0,
    takerFee: v.takerFee, solana: v.solana, lastTradedAt: t.last_traded_at,
    rankable: flags.length === 0,
    flags,
  };
}

function poolFor(mint: string, pools: OnchainPool[]): SpotPool | undefined {
  const tokenId = `solana_${mint}`;
  const candidates = pools
    .filter((p) => p.relationships.base_token.data.id === tokenId || p.relationships.quote_token.data.id === tokenId)
    .map((p) => {
      const isBase = p.relationships.base_token.data.id === tokenId;
      return {
        address: p.attributes.address, name: p.attributes.name, dex: p.relationships.dex.data.id,
        priceUsd: Number(isBase ? p.attributes.base_token_price_usd : p.attributes.quote_token_price_usd),
        reserveUsd: Number(p.attributes.reserve_in_usd), volume24hUsd: Number(p.attributes.volume_usd.h24),
        tokenIsBase: isBase,
        other: (isBase ? p.relationships.quote_token : p.relationships.base_token).data.id.replace('solana_', ''),
      };
    })
    .filter((p) => p.priceUsd > 0 && p.reserveUsd > 0);
  // Prefer pools against USDC, USDT or SOL: their price is the cleanest dollar price.
  // Then the pool that trades most sets the live price. Reserve alone can pick a pool whose USD
  // reserve is mispriced or that rarely trades, so its last price is stale.
  const deep = candidates.filter((p) => p.reserveUsd >= 100_000);
  const pool = deep.length ? deep : candidates;
  const major = pool.filter((p) => MAJOR_QUOTES.has(p.other));
  // A pool with no trades in 24 hours shows a stale last price, not a market.
  const traded = (major.length ? major : pool).filter((p) => p.volume24hUsd >= 1_000);
  const pick = traded.sort((a, b) => b.volume24hUsd - a.volume24hUsd)[0];
  if (!pick) return undefined;
  const { other: _other, ...rest } = pick;
  return rest;
}

/** Perps on cheap tokens are often quoted per 1,000 or 1,000,000 units (1000BONK, kPEPE, 1MBABYDOGE). */
export function contractMultiplier(symbol: string): number {
  if (/^(1000000|1M)[A-Z]/.test(symbol)) return 1_000_000;
  if (/^(1000|k)[A-Z]/.test(symbol)) return 1_000;
  return 1;
}

type Snap = { at: number; rows: AssetRow[]; perps: Map<string, PerpRow[]> };
const SNAP_FILE = resolve(process.env.SNAPSHOT_FILE ?? 'data/snapshot.json');
let latest: Snap | undefined;
let building: Promise<Snap> | undefined;

// The last snapshot is saved so a restart serves data at once, then refreshes in the background.
try {
  const s = JSON.parse(readFileSync(SNAP_FILE, 'utf8'));
  latest = { at: s.at, rows: s.rows, perps: new Map(s.perps) };
} catch { latest = undefined; }

function save(s: Snap) {
  try {
    mkdirSync(dirname(SNAP_FILE), { recursive: true });
    writeFileSync(SNAP_FILE + '.tmp', JSON.stringify({ at: s.at, rows: s.rows, perps: [...s.perps] }));
    renameSync(SNAP_FILE + '.tmp', SNAP_FILE);
  } catch { /* read-only disk is fine */ }
}

function rebuild() {
  if (!building) building = build().then((s) => { save(s); return s; }).finally(() => (building = undefined));
  return building;
}

/**
 * Latest market snapshot. Older than `maxAgeMs` triggers a refresh; callers still get the old one
 * at once (stale-while-revalidate) unless there is none yet. `maxAgeMs = 0` waits for fresh data.
 */
export async function snapshot(maxAgeMs = 60_000): Promise<Snap> {
  if (latest && Date.now() - latest.at < maxAgeMs) return latest;
  const p = rebuild();
  if (latest && maxAgeMs > 0) { p.catch(() => {}); return latest; }
  return p;
}

async function build() {
  await refreshBinanceIntervals();
  const assets = await loadUniverse();
  const coinIds = assets.filter((a) => a.coinId).map((a) => a.coinId!);
  const rwaIds = assets.filter((a) => a.rwaId).map((a) => a.rwaId!);
  const mints = [...new Set(assets.flatMap((a) => a.spotTokens.map((t) => t.mint)))];

  const [tickers, prices, extra, ...tokenPages] = await Promise.all([
    perpTickers(coinIds, rwaIds),
    simplePrice(coinIds),
    poolsMulti(EXTRA_POOLS).catch(() => ({ data: [] as OnchainPool[] })),
    ...chunk(mints, 30).map((c) => tokensMulti(c)),
  ]);
  const pools = [
    ...extra.data,
    ...tokenPages.flatMap((p) => p.included ?? []).filter((x): x is OnchainPool => (x as OnchainPool).type === 'pool'),
  ];

  const nowS = Date.now() / 1000;
  const perps = new Map<string, PerpRow[]>();
  for (const t of tickers) {
    const key = t.rwa_id ? `rwa:${t.rwa_id}` : t.coin_id ? `coin:${t.coin_id}` : undefined;
    if (!key) continue;
    const row = perpRow(t, nowS);
    if (!row) continue;
    (perps.get(key) ?? perps.set(key, []).get(key)!).push(row);
  }

  const rows: AssetRow[] = [];
  // Token-2022 multipliers and transfer fees, read on-chain. If the RPC fails, premiums of
  // multiplier tokens would be wrong, so those legs are marked unknown rather than assumed 1.
  const facts: Map<string, MintFacts> = await mintFactsMany(assets.flatMap((a) => a.spotTokens.map((t) => t.mint))).catch(() => new Map());

  for (const a of assets) {
    const p = (perps.get(a.key) ?? []).sort((x, y) => y.openInterestUsd - x.openInterestUsd);
    const spot = a.spotTokens
      .map((t) => ({ token: t, pool: poolFor(t.mint, pools) }))
      .filter((s): s is { token: typeof s.token; pool: SpotPool } => !!s.pool)
      .sort((x, y) => y.pool.reserveUsd - x.pool.reserveUsd);

    // Reference = median index price of the liquid perps. It is what those perps settle against,
    // it is sampled at the same moment as their funding, and it works the same for crypto and stocks.
    let referencePrice: number;
    let referenceSource: string;
    const liquid = p.filter((r) => r.openInterestUsd >= MIN_OI_USD && Number.isFinite(r.index) && !r.flags.includes('stale'));
    if (liquid.length >= 2) {
      referencePrice = median(liquid.map((r) => r.index));
      referenceSource = `Median index price of ${liquid.length} liquid perps`;
    } else if (a.coinId && prices[a.coinId]?.usd) {
      referencePrice = prices[a.coinId].usd!;
      referenceSource = 'CoinGecko aggregated spot price';
    } else {
      referencePrice = median(p.map((r) => r.index));
      referenceSource = `Median index price of ${p.length} perps (none liquid)`;
    }

    // A perp whose index is far from the reference uses a contract size we did not recognize
    // (or tracks something else). Its basis and hedge ratio would be wrong, so never rank it.
    for (const r of p) {
      if (Number.isFinite(r.index) && Math.abs(r.index / referencePrice - 1) > 0.2) {
        r.flags.push('unit mismatch');
        r.rankable = false;
      }
    }
    const good = p.filter((r) => r.rankable);

    const best = [...good].sort((x, y) => y.apr - x.apr)[0];
    const bestSolana = [...good].filter((r) => r.solana).sort((x, y) => y.apr - x.apr)[0];
    const totalOi = p.reduce((s, r) => s + r.openInterestUsd, 0);
    // OI-weighted funding across rankable venues: what the market as a whole is paying.
    const wApr = good.length ? good.reduce((s, r) => s + r.apr * r.openInterestUsd, 0) / good.reduce((s, r) => s + r.openInterestUsd, 0) : NaN;

    rows.push({
      key: a.key, kind: a.kind, symbol: a.symbol, name: a.name, image: a.image,
      market: statusFor(a.kind),
      referencePrice, referenceSource,
      // A token whose price is far from the reference probably wraps a different unit
      // (e.g. a fraction of an ounce), so it cannot hedge the perp one-for-one. Drop it.
      spot: spot
        .map((s) => {
          const f = facts.get(s.token.mint);
          const m = f?.multiplier ?? 1;
          const perUnit = s.pool.priceUsd / m;
          return {
            ...s.token, pool: s.pool, pricePerUnit: perUnit, multiplier: f?.multiplier,
            pendingMultiplier: f?.pending, transferFeeBps: f?.transferFeeBps,
            premium: premium(perUnit, referencePrice),
          };
        })
        .filter((s) => !(Math.abs(s.premium) > 0.2)),
      perpCount: p.length, rankableCount: good.length, totalOiUsd: totalOi,
      oiWeightedApr: wApr, medianApr: median(good.map((r) => r.apr)),
      best: best && { exchangeId: best.exchangeId, market: best.market, apr: best.apr, solana: best.solana, intervalHours: best.intervalHours },
      bestSolana: bestSolana && { exchangeId: bestSolana.exchangeId, market: bestSolana.market, apr: bestSolana.apr, solana: true, intervalHours: bestSolana.intervalHours },
    });
  }

  latest = { at: Date.now(), rows, perps };
  return latest;
}

function chunk<T>(xs: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n));
  return out;
}

export type { MarketStatus, IntervalSource, Asset };
