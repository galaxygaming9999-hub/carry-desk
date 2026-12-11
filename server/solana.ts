import { cachedJson, setPacing } from './http.ts';
import { buyCost, sellCost } from '../shared/carry.ts';
import type { QuoteResult } from '../shared/types.ts';
import { mintFacts, type MintFacts } from '../shared/token2022.ts';

const RPC = process.env.SOLANA_RPC_URL?.trim() || 'https://api.mainnet-beta.solana.com';
const JUP = process.env.JUPITER_API_URL?.trim() || 'https://lite-api.jup.ag/swap/v1';
export const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const TOKEN_PROGRAMS = [
  'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',  // SPL Token
  'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb',  // Token-2022 (xStocks use it)
];

setPacing('solana-rpc', 150);
setPacing('jupiter', 1_100);

async function rpc<T>(method: string, params: unknown[], ttlMs: number): Promise<T> {
  const r = await cachedJson<{ result?: T; error?: { message: string } }>({
    source: 'solana-rpc', url: RPC, logPath: method, method: 'POST', ttlMs, fresh: ttlMs <= 1,
    body: { jsonrpc: '2.0', id: 1, method, params },
  });
  if (r.error) throw new Error(`RPC ${method}: ${r.error.message}`);
  return r.result as T;
}

const B58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
export const isAddress = (s: string) => B58.test(s);

interface ParsedAccount { account: { data: { parsed: { info: { mint: string; tokenAmount: { uiAmount: number | null } } } } } }

/** Every token balance of a wallet (both token programs), plus native SOL as wrapped SOL. */
export async function walletBalances(owner: string): Promise<{ mint: string; amount: number }[]> {
  const [lamports, ...programs] = await Promise.all([
    rpc<{ value: number }>('getBalance', [owner], 30_000),
    ...TOKEN_PROGRAMS.map((programId) =>
      rpc<{ value: ParsedAccount[] }>('getTokenAccountsByOwner', [owner, { programId }, { encoding: 'jsonParsed' }], 30_000)),
  ]);
  const sums = new Map<string, number>();
  for (const p of programs) for (const a of p.value) {
    const info = a.account.data.parsed.info;
    const amt = info.tokenAmount.uiAmount ?? 0;
    if (amt > 0) sums.set(info.mint, (sums.get(info.mint) ?? 0) + amt);
  }
  const sol = lamports.value / 1e9;
  if (sol > 0) sums.set('So11111111111111111111111111111111111111112', (sums.get('So11111111111111111111111111111111111111112') ?? 0) + sol);
  return [...sums].map(([mint, amount]) => ({ mint, amount }));
}

interface JupQuote {
  inAmount: string; outAmount: string; priceImpactPct: string;
  routePlan: { swapInfo: { label: string } }[];
}

const quote = (inputMint: string, outputMint: string, amount: bigint) =>
  cachedJson<JupQuote>({
    source: 'jupiter', ttlMs: 30_000,
    url: `${JUP}/quote?inputMint=${inputMint}&outputMint=${outputMint}&amount=${amount}&slippageBps=50&restrictIntermediateTokens=true`,
    logPath: `/quote ${inputMint.slice(0, 4)}…→${outputMint.slice(0, 4)}…`,
  });

/**
 * Round trip on Solana for `usd` of the token: buy with USDC, then sell the same units back.
 * Costs are measured against the CoinGecko pool mid price, so fees, price impact and routing
 * are all included.
 */
export async function roundTrip(mint: string, decimals: number, usd: number, midPrice: number): Promise<QuoteResult> {
  const buy = await quote(USDC, mint, BigInt(Math.round(usd * 1e6)));
  const unitsRaw = BigInt(buy.outAmount);
  const units = Number(unitsRaw) / 10 ** decimals;
  const sell = await quote(mint, USDC, unitsRaw);
  const usdOut = Number(sell.outAmount) / 1e6;
  const b = buyCost(usd, units, midPrice);
  const s = sellCost(units, usdOut, midPrice);
  return {
    mint, usd, units, midPrice,
    buyCost: b, sellCost: s, roundTrip: 1 - usdOut / usd,
    route: [...new Set([...buy.routePlan, ...sell.routePlan].map((r) => r.swapInfo.label))],
    priceImpactPct: Number(buy.priceImpactPct) + Number(sell.priceImpactPct),
  };
}

/** Token decimals straight from the mint account. */
export async function mintDecimals(mint: string): Promise<number> {
  const r = await rpc<{ value: { data: { parsed: { info: { decimals: number } } } } | null }>(
    'getAccountInfo', [mint, { encoding: 'jsonParsed' }], 24 * 3_600_000);
  const d = r.value?.data?.parsed?.info?.decimals;
  if (typeof d !== 'number') throw new Error('not a token mint');
  return d;
}

/**
 * Multiplier and transfer fee of each mint, read from the chain (getMultipleAccounts, 100 per call).
 * Cached 30 minutes: multipliers change around dividend dates, a few times a year per stock.
 * A mint the RPC does not return gets no entry; callers treat that as "unknown", not as 1.
 */
export async function mintFactsMany(mints: string[]): Promise<Map<string, MintFacts>> {
  const out = new Map<string, MintFacts>();
  const uniq = [...new Set(mints)].filter(isAddress).sort();
  const nowSec = Math.floor(Date.now() / 1000);
  for (let i = 0; i < uniq.length; i += 100) {
    const batch = uniq.slice(i, i + 100);
    const r = await rpc<{ value: ({ owner: string; data: { parsed?: { info?: { extensions?: { extension: string; state: unknown }[] } } } } | null)[] }>(
      'getMultipleAccounts', [batch, { encoding: 'jsonParsed' }], 30 * 60_000);
    r.value.forEach((acc, k) => {
      if (acc) out.set(batch[k], mintFacts(acc.data?.parsed?.info, acc.owner, nowSec));
    });
  }
  return out;
}

export interface SwapTx {
  /** Unsigned v0 transaction, base64. The user's wallet is the only signer. */
  transaction: string;
  lastValidBlockHeight: number;
  /** Jupiter simulated the transaction for this wallet; non-null means it would fail as is. */
  simulationError: string | null;
  inUsd: number;
  outUnitsRaw: string;
  priceImpactPct: number;
  route: string[];
  priorityFeeLamports: number;
}

/**
 * Build (never sign) a Jupiter swap of `usd` USDC into `mint` for `owner`. The browser hands the
 * bytes to the user's wallet, which shows them and signs. Priority fee is capped at 0.001 SOL.
 * Quotes expire after about 60 to 90 seconds, so callers should sign right away.
 */
export async function buildBuyTx(mint: string, usd: number, owner: string): Promise<SwapTx> {
  if (!isAddress(mint) || !isAddress(owner)) throw new Error('bad address');
  const q = await cachedJson<JupQuote & Record<string, unknown>>({
    source: 'jupiter', ttlMs: 1, fresh: true,
    url: `${JUP}/quote?inputMint=${USDC}&outputMint=${mint}&amount=${BigInt(Math.round(usd * 1e6))}&slippageBps=50&restrictIntermediateTokens=true`,
    logPath: `/quote USDC→${mint.slice(0, 4)}… (for swap)`,
  });
  const r = await cachedJson<{
    swapTransaction?: string; lastValidBlockHeight: number; prioritizationFeeLamports?: number;
    simulationError?: { error?: string; errorCode?: string } | null; error?: string;
  }>({
    source: 'jupiter', ttlMs: 1, fresh: true, method: 'POST', url: `${JUP}/swap`, logPath: '/swap (unsigned tx)',
    body: {
      quoteResponse: q, userPublicKey: owner, wrapAndUnwrapSol: true, dynamicComputeUnitLimit: true,
      prioritizationFeeLamports: { priorityLevelWithMaxLamports: { maxLamports: 1_000_000, priorityLevel: 'high' } },
    },
  });
  if (!r.swapTransaction) throw new Error(r.error ?? 'Jupiter returned no transaction');
  return {
    transaction: r.swapTransaction, lastValidBlockHeight: r.lastValidBlockHeight,
    simulationError: r.simulationError ? (r.simulationError.error ?? r.simulationError.errorCode ?? 'simulation failed') : null,
    inUsd: usd, outUnitsRaw: q.outAmount, priceImpactPct: Number(q.priceImpactPct),
    route: [...new Set(q.routePlan.map((x) => x.swapInfo.label))],
    priorityFeeLamports: r.prioritizationFeeLamports ?? 0,
  };
}

/** Status of a sent transaction, for the browser to poll. */
export async function txStatus(signature: string): Promise<{ status: 'pending' | 'confirmed' | 'finalized' | 'failed'; err?: unknown }> {
  if (!/^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(signature)) throw new Error('bad signature');
  const r = await rpc<{ value: ({ confirmationStatus?: string; err: unknown } | null)[] }>(
    'getSignatureStatuses', [[signature], { searchTransactionHistory: false }], 1);
  const s = r.value[0];
  if (!s) return { status: 'pending' };
  if (s.err) return { status: 'failed', err: s.err };
  return { status: s.confirmationStatus === 'finalized' ? 'finalized' : s.confirmationStatus === 'confirmed' ? 'confirmed' : 'pending' };
}
