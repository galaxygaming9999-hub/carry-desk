import { cachedJson, setPacing } from './http.ts';

// Plans:
//  pro    -> paid key (Analyst/Lite/Pro, incl. the hackathon key): pro-api.coingecko.com
//  demo   -> free Demo key: api.coingecko.com
//  public -> no key: api.coingecko.com (keyless) and the public GeckoTerminal API for onchain data
export type Plan = 'pro' | 'demo' | 'public';

const key = process.env.COINGECKO_API_KEY?.trim() ?? '';
// A plan without a key (e.g. a host where the key was not pasted yet) falls back to the keyless API.
export const plan: Plan = key ? ((process.env.COINGECKO_API_PLAN?.trim() as Plan) || 'pro') : 'public';
if (!key && process.env.COINGECKO_API_PLAN?.trim() && process.env.COINGECKO_API_PLAN.trim() !== 'public') {
  console.warn(`COINGECKO_API_PLAN=${process.env.COINGECKO_API_PLAN} but COINGECKO_API_KEY is empty: using the keyless public API.`);
}

const base = plan === 'pro' ? 'https://pro-api.coingecko.com/api/v3' : 'https://api.coingecko.com/api/v3';
const onchainBase = plan === 'public' ? 'https://api.geckoterminal.com/api/v2' : `${base}/onchain`;
const headers: Record<string, string> =
  plan === 'pro' ? { 'x-cg-pro-api-key': key } : plan === 'demo' ? { 'x-cg-demo-api-key': key } : {};

// Pro: 500 calls/min on the hackathon plan. Demo: 30/min. Keyless: much lower, so we go slowly.
setPacing('coingecko', plan === 'pro' ? 130 : plan === 'demo' ? 2_100 : 3_000);
setPacing('coingecko-onchain', plan === 'pro' ? 130 : 2_100);

export function cg<T>(path: string, ttlMs: number): Promise<T> {
  return cachedJson<T>({ source: 'coingecko', url: base + path, logPath: path, headers, ttlMs });
}

export function onchain<T>(path: string, ttlMs: number): Promise<T> {
  return cachedJson<T>({ source: 'coingecko-onchain', url: onchainBase + path, logPath: '/onchain' + path, headers, ttlMs });
}

export const MIN = 60_000;
export const HOUR = 60 * MIN;

// ---------- Typed endpoints ----------

export interface DerivTicker {
  market: string;
  symbol: string;
  index_id: string | null;
  coin_id: string | null;
  rwa_id: string | null;
  exchange_id: string;
  price: string;
  contract_type: string;
  index: number | null;
  basis: number | null;
  spread: number | null;
  funding_rate: number | null;
  open_interest: number | null;
  volume_24h: number | null;
  last_traded_at: number;
}

/** All perpetual tickers for the given coins and RWAs, every page. */
export async function perpTickers(coinIds: string[], rwaIds: string[]): Promise<DerivTicker[]> {
  const out: DerivTicker[] = [];
  const q = new URLSearchParams({ contract_type: 'perpetual', per_page: '250' });
  if (coinIds.length) q.set('coin_ids', coinIds.join(','));
  if (rwaIds.length) q.set('rwa_ids', rwaIds.join(','));
  for (let page = 1; page <= 20; page++) {
    q.set('page', String(page));
    const rows = await cg<DerivTicker[]>(`/derivatives?${q}`, 2 * MIN);
    out.push(...rows);
    if (rows.length < 250) break;
  }
  return out;
}

export interface CoinListItem { id: string; symbol: string; name: string; platforms?: Record<string, string> }
export const coinsListWithPlatforms = () => cg<CoinListItem[]>('/coins/list?include_platform=true', 24 * HOUR);

export interface RwaListItem { id: string; symbol: string; name: string; asset_type: string }
export const rwaList = () => cg<RwaListItem[]>('/rwas/list', 24 * HOUR);

export interface RwaDetail {
  id: string; symbol: string; name: string; asset_type: string;
  image?: { small?: string; thumb?: string };
  tokens?: { id: string; symbol: string; name: string; platforms: Record<string, string>; issuer_details?: { id: string; name: string } }[];
}
export const rwaDetail = (id: string) => cg<RwaDetail>(`/rwas/${encodeURIComponent(id)}?tokens=true`, 12 * HOUR);

export interface SimplePrice { [id: string]: { usd?: number; usd_24h_change?: number; last_updated_at?: number } }
export const simplePrice = (ids: string[]) =>
  cg<SimplePrice>(`/simple/price?ids=${ids.join(',')}&vs_currencies=usd&include_24hr_change=true&include_last_updated_at=true`, 1 * MIN);

// Onchain (GeckoTerminal-format JSON:API)
export interface JsonApi<T, I = unknown> { data: T; included?: I[] }
export interface OnchainToken {
  id: string;
  attributes: { address: string; name: string; symbol: string; decimals: number; price_usd: string | null; total_reserve_in_usd?: string | null };
  relationships?: { top_pools?: { data: { id: string; type: string }[] } };
}
export interface OnchainPool {
  id: string;
  type: string;
  attributes: {
    address: string; name: string;
    base_token_price_usd: string; quote_token_price_usd: string;
    reserve_in_usd: string; volume_usd: { h24: string };
    pool_created_at?: string;
  };
  relationships: {
    base_token: { data: { id: string } };
    quote_token: { data: { id: string } };
    dex: { data: { id: string } };
  };
}

export const tokensMulti = (addresses: string[]) =>
  onchain<JsonApi<OnchainToken[], OnchainPool>>(
    `/networks/solana/tokens/multi/${addresses.join(',')}?include=top_pools`, 2 * MIN,
  );

export interface OhlcvResp { data: { attributes: { ohlcv_list: [number, number, number, number, number, number][] } } }
export const poolOhlcv = (pool: string, timeframe: 'minute' | 'hour' | 'day', aggregate: number, limit: number, tokenAddr: string) =>
  onchain<OhlcvResp>(
    `/networks/solana/pools/${pool}/ohlcv/${timeframe}?aggregate=${aggregate}&limit=${limit}&currency=usd&token=${tokenAddr}`,
    10 * MIN,
  );

export const poolsMulti = (addresses: string[]) =>
  onchain<JsonApi<OnchainPool[]>>(`/networks/solana/pools/multi/${addresses.join(',')}`, 2 * MIN);
