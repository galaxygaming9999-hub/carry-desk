import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { coinsListWithPlatforms, rwaList, rwaDetail } from './coingecko.ts';

// Which assets the desk covers. Each asset needs a perp market (CoinGecko derivatives) and a
// token on Solana for the spot leg (CoinGecko onchain pools).

export type Kind = 'crypto' | 'stock' | 'etf' | 'commodity';

export interface SpotToken {
  mint: string;
  symbol: string;
  name: string;
  /** Who issues the token, for tokenized assets (xStocks, Ondo...). */
  issuer?: string;
  /** CoinGecko coin id of this token. */
  coinId?: string;
}

export interface Asset {
  key: string;            // "coin:solana" or "rwa:tesla"
  kind: Kind;
  symbol: string;         // display ticker, e.g. SOL or TSLA
  name: string;
  coinId?: string;        // for crypto: CoinGecko coin id used for perps and reference price
  rwaId?: string;         // for RWAs: CoinGecko RWA id used for perps
  image?: string;
  spotTokens: SpotToken[];
}

const WSOL = 'So11111111111111111111111111111111111111112';

// Crypto: perps are on `coinId`; the Solana spot leg is `spotCoinId`'s Solana token.
const CRYPTO: { coinId: string; symbol: string; name: string; spotCoinId?: string; mint?: string }[] = [
  { coinId: 'solana', symbol: 'SOL', name: 'Solana', mint: WSOL },
  { coinId: 'bitcoin', symbol: 'BTC', name: 'Bitcoin', spotCoinId: 'coinbase-wrapped-btc' },
  { coinId: 'ethereum', symbol: 'ETH', name: 'Ethereum', spotCoinId: 'ethereum-wormhole' },
  { coinId: 'jupiter-exchange-solana', symbol: 'JUP', name: 'Jupiter' },
  { coinId: 'jito-governance-token', symbol: 'JTO', name: 'Jito' },
  { coinId: 'bonk', symbol: 'BONK', name: 'Bonk' },
  { coinId: 'dogwifcoin', symbol: 'WIF', name: 'dogwifhat' },
  { coinId: 'pyth-network', symbol: 'PYTH', name: 'Pyth Network' },
  { coinId: 'raydium', symbol: 'RAY', name: 'Raydium' },
  { coinId: 'pudgy-penguins', symbol: 'PENGU', name: 'Pudgy Penguins' },
  { coinId: 'official-trump', symbol: 'TRUMP', name: 'Official Trump' },
];

// Stocks, ETFs and gold, by symbol; ids are looked up in CoinGecko's RWA list.
const RWA_SYMBOLS: { symbol: string; types: string[] }[] = [
  { symbol: 'tsla', types: ['stock'] }, { symbol: 'nvda', types: ['stock'] }, { symbol: 'aapl', types: ['stock'] },
  { symbol: 'msft', types: ['stock'] }, { symbol: 'amzn', types: ['stock'] }, { symbol: 'googl', types: ['stock'] },
  { symbol: 'meta', types: ['stock'] }, { symbol: 'coin', types: ['stock'] }, { symbol: 'mstr', types: ['stock'] },
  { symbol: 'hood', types: ['stock'] }, { symbol: 'crcl', types: ['stock'] }, { symbol: 'spy', types: ['etf'] },
  { symbol: 'qqq', types: ['etf'] }, { symbol: 'xau', types: ['commodity'] },
];

// The universe changes rarely and takes ~20 calls to build, so it is kept on disk for 12 hours.
const FILE = resolve(process.env.UNIVERSE_FILE ?? 'data/universe.json');
const TTL = 12 * 3_600_000;
let cached: { at: number; assets: Asset[] } | undefined;
try { cached = JSON.parse(readFileSync(FILE, 'utf8')); } catch { cached = undefined; }

export async function loadUniverse(): Promise<Asset[]> {
  if (cached && Date.now() - cached.at < TTL) return cached.assets;
  try {
    const fresh = await buildUniverse();
    cached = { at: Date.now(), assets: fresh };
    try { mkdirSync(dirname(FILE), { recursive: true }); writeFileSync(FILE, JSON.stringify(cached)); } catch { /* read-only disk is fine */ }
  } catch (e) {
    if (!cached) throw e; // serve the old universe if the refresh fails
  }
  return cached.assets;
}

async function buildUniverse(): Promise<Asset[]> {

  const [coins, rwas] = await Promise.all([coinsListWithPlatforms(), rwaList()]);
  const coinById = new Map(coins.map((c) => [c.id, c]));
  const assets: Asset[] = [];

  for (const c of CRYPTO) {
    const spotId = c.spotCoinId ?? c.coinId;
    const mint = c.mint ?? coinById.get(spotId)?.platforms?.solana;
    if (!mint) continue;
    const spot = coinById.get(spotId);
    assets.push({
      key: `coin:${c.coinId}`, kind: 'crypto', symbol: c.symbol, name: c.name, coinId: c.coinId,
      spotTokens: [{ mint, symbol: spot?.symbol.toUpperCase() ?? c.symbol, name: spot?.name ?? c.name, coinId: spotId }],
    });
  }

  for (const want of RWA_SYMBOLS) {
    const r = rwas.find((x) => x.symbol.toLowerCase() === want.symbol && want.types.includes(x.asset_type));
    if (!r) continue;
    let d;
    try { d = await rwaDetail(r.id); } catch { continue; }
    const spotTokens: SpotToken[] = (d.tokens ?? [])
      .filter((t) => t.platforms?.solana)
      .map((t) => ({ mint: t.platforms.solana, symbol: t.symbol.toUpperCase(), name: t.name, issuer: t.issuer_details?.name, coinId: t.id }));
    if (!spotTokens.length) continue;
    assets.push({
      key: `rwa:${r.id}`, kind: r.asset_type as Kind, symbol: r.symbol.toUpperCase(), name: r.name, rwaId: r.id,
      image: d.image?.small, spotTokens,
    });
  }

  return assets;
}
