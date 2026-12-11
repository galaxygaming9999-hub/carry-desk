import type { Matrix } from '../../shared/matrix.ts';
import type { AssetRow, AssetDetail, QuoteResult, WalletHolding } from '../../shared/types.ts';

async function get<T>(path: string): Promise<T> {
  const r = await fetch(path);
  const body = await r.json().catch(() => ({ error: `HTTP ${r.status}` }));
  if (!r.ok || body?.error) throw new Error(body?.error ?? `HTTP ${r.status}`);
  return body as T;
}

export interface BacktestData {
  spot: { t: number; v: number }[]; spotSource: string;
  perp: { t: number; v: number }[]; perpSource: string | null; perpProxy: boolean;
  funding: { t: number; v: number }[]; fundingSource: string | null;
}

export interface CallLogEntry { at: number; source: string; path: string; status: number | 'error'; ms: number }

export const api = {
  meta: () => get<{ plan: string; dataSource: string }>('/api/meta'),
  assets: () => get<{ at: number; rows: AssetRow[] }>('/api/assets'),
  asset: (key: string) => get<AssetDetail>(`/api/assets/${encodeURIComponent(key)}`),
  quote: (mint: string, usd: number) => get<QuoteResult>(`/api/quote?mint=${mint}&usd=${Math.round(usd)}`),
  wallet: (address: string) => get<{ owner: string; holdings: WalletHolding[]; otherTokens: number }>(`/api/wallet/${address}`),
  matrix: () => get<Matrix & { at: number }>('/api/matrix'),
  backtestData: (key: string, exchange: string, symbol: string, mint?: string) =>
    get<BacktestData>(`/api/backtest-data?key=${encodeURIComponent(key)}&exchange=${encodeURIComponent(exchange)}&symbol=${encodeURIComponent(symbol)}${mint ? `&mint=${mint}` : ''}`),
  calls: () => get<CallLogEntry[]>('/api/calls'),
  fundingHistory: (exchange: string, symbol: string) =>
    get<{ points: { t: number; apr: number }[]; source: string | null }>(
      `/api/funding-history?exchange=${encodeURIComponent(exchange)}&symbol=${encodeURIComponent(symbol)}`),
};
