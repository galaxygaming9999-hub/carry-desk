/** "Binance (Futures)" -> "Binance", "OKX (Futures)" -> "OKX", "KuCoin Futures" -> "KuCoin". */
export function venueName(market: string): string {
  return market
    .replace(/\s*\((Futures|Derivatives)\)\s*$/i, '')
    .replace(/\s+(Futures|Derivatives|Perps|Perpetuals)\s*$/i, '')
    .trim() || market;
}
