// Checks that CoinGecko's funding_rate, read as "percent per the venue's interval", matches what
// the venues themselves report. This is how the 'checked' intervals in server/venues.ts were set.
//
//   npm run verify:funding
//
// A ratio near 1 means the unit and interval are right. Funding moves between samples, so small
// differences are expected; a ratio near 8 or 0.125 would mean a wrong interval.

const CG = process.env.COINGECKO_API_KEY
  ? { base: process.env.COINGECKO_API_PLAN === 'demo' ? 'https://api.coingecko.com/api/v3' : 'https://pro-api.coingecko.com/api/v3',
      headers: { [process.env.COINGECKO_API_PLAN === 'demo' ? 'x-cg-demo-api-key' : 'x-cg-pro-api-key']: process.env.COINGECKO_API_KEY } as Record<string, string> }
  : { base: 'https://api.coingecko.com/api/v3', headers: {} as Record<string, string> };

async function json<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, init);
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r.json() as Promise<T>;
}

interface Ticker { exchange_id: string; symbol: string; funding_rate: number | null }

const venues: { id: string; cgSymbol: string; label: string; intervalH: number; own: () => Promise<number> }[] = [
  {
    id: 'hyperliquid', cgSymbol: 'SOL-USD', label: 'Hyperliquid SOL', intervalH: 1,
    own: async () => {
      const [meta, ctx] = await json<[{ universe: { name: string }[] }, { funding: string }[]]>('https://api.hyperliquid.xyz/info', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type: 'metaAndAssetCtxs' }),
      });
      return Number(ctx[meta.universe.findIndex((u) => u.name === 'SOL')].funding) * 100;
    },
  },
  {
    id: 'pacifica', cgSymbol: 'SOL-PERP_USDC', label: 'Pacifica SOL', intervalH: 1,
    own: async () => {
      const r = await json<{ data: { symbol: string; funding_rate: string }[] }>('https://api.pacifica.fi/api/v1/info');
      return Number(r.data.find((m) => m.symbol === 'SOL')!.funding_rate) * 100;
    },
  },
  {
    id: 'backpack-futures', cgSymbol: 'SOL_USDC_PERP', label: 'Backpack SOL', intervalH: 1,
    own: async () => {
      const r = await json<{ fundingRate: string }[]>('https://api.backpack.exchange/api/v1/markPrices?symbol=SOL_USDC_PERP');
      return Number(r[0].fundingRate) * 100;
    },
  },
  {
    id: 'binance_futures', cgSymbol: 'SOLUSDT', label: 'Binance SOLUSDT', intervalH: 8,
    own: async () => {
      const r = await json<{ lastFundingRate: string }>('https://fapi.binance.com/fapi/v1/premiumIndex?symbol=SOLUSDT');
      return Number(r.lastFundingRate) * 100;
    },
  },
];

const tickers = await json<Ticker[]>(`${CG.base}/derivatives?coin_ids=solana&contract_type=perpetual&per_page=250`, { headers: CG.headers });

console.log('venue'.padEnd(18), 'CoinGecko %'.padStart(12), 'venue API %'.padStart(12), 'ratio'.padStart(7), '  interval');
for (const v of venues) {
  const t = tickers.find((x) => x.exchange_id === v.id && x.symbol === v.cgSymbol);
  let own = NaN;
  try { own = await v.own(); } catch (e) { console.log(v.label.padEnd(18), 'venue API failed:', (e as Error).message); continue; }
  const cg = t?.funding_rate ?? NaN;
  const ratio = cg / own;
  console.log(v.label.padEnd(18), cg.toFixed(6).padStart(12), own.toFixed(6).padStart(12), ratio.toFixed(2).padStart(7), `  ${v.intervalH}h`);
}

export {};
