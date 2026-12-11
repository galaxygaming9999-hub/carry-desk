export const pct = (x: number, dp = 2) => (Number.isFinite(x) ? `${(x * 100).toFixed(dp)}%` : '–');
export const signedPct = (x: number, dp = 2) => (Number.isFinite(x) ? `${x > 0 ? '+' : ''}${(x * 100).toFixed(dp)}%` : '–');
export const bps = (x: number) => (Number.isFinite(x) ? `${(x * 10_000).toFixed(1)} bps` : '–');

export function usd(x: number, opts: { compact?: boolean; signed?: boolean } = {}) {
  if (!Number.isFinite(x)) return '–';
  const sign = opts.signed && x > 0 ? '+' : '';
  if (opts.compact) {
    return sign + new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 1 }).format(x);
  }
  return sign + new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 }).format(x);
}

/** Price with enough significant digits for memecoins. */
export function price(x: number) {
  if (!Number.isFinite(x)) return '–';
  if (x >= 1000) return x.toLocaleString('en-US', { maximumFractionDigits: 2 });
  if (x >= 1) return x.toLocaleString('en-US', { maximumFractionDigits: 4 });
  return x.toPrecision(4);
}

export function ago(ms: number) {
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  return `${(s / 3600).toFixed(1)}h ago`;
}

export const tone = (x: number) => (!Number.isFinite(x) || x === 0 ? '' : x > 0 ? 'pos' : 'neg');
