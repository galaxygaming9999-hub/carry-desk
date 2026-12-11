import { useEffect, useMemo, useState } from 'react';
import { spreads, type Matrix } from '../../shared/matrix.ts';
import { api } from './api.ts';
import { ago, bps, pct, usd } from './format.ts';
import { venueName } from './venue-name.ts';
import { CsvButton } from './ui.tsx';
import { toCsv } from '../../shared/csv.ts';

export function Spreads(props: { onOpen: (key: string, venueKey?: string) => void }) {
  const [m, setM] = useState<Matrix & { at: number }>();
  const [err, setErr] = useState('');
  const [solanaOnly, setSolanaOnly] = useState(false);
  const [size, setSize] = useState(10_000);
  const [days, setDays] = useState(30);

  useEffect(() => {
    api.matrix().then(setM).catch((e) => setErr(e.message));
    const id = setInterval(() => api.matrix().then(setM).catch(() => {}), 60_000);
    return () => clearInterval(id);
  }, []);

  const list = useMemo(() => (m ? spreads(m).filter((s) => !solanaOnly || s.solanaLeg) : []), [m, solanaOnly]);

  if (err) return <div className="banner bad">Could not load spreads: {err}</div>;
  if (!m) return <div className="loading">Loading funding spreads…</div>;

  return (
    <section className="page">
      <div className="page-head">
        <div>
          <h2>Cross-venue funding spreads</h2>
          <p className="muted">
            The other way to collect funding: short the perp where funding is highest and long the same perp where it is lowest.
            No spot leg and no premium risk, but two venues, two margin accounts, and either rate can move.
            Only liquid markets with a confirmed funding interval are used, because both legs need a correct APR.
          </p>
        </div>
        <span className="muted small">Updated {ago(m.at)}</span>
      </div>
      <div className="toolbar">
        <label className="check"><input type="checkbox" checked={solanaOnly} onChange={(e) => setSolanaOnly(e.target.checked)} /> At least one leg on Solana</label>
        <label className="sortby">Size (USD per leg)<input type="number" min={100} step={100} value={size} onChange={(e) => setSize(Math.max(100, Number(e.target.value)))} style={{ width: 110 }} /></label>
        <label className="sortby">Hold (days)<input type="number" min={1} max={365} value={days} onChange={(e) => setDays(Math.max(1, Number(e.target.value)))} style={{ width: 80 }} /></label>
        <CsvButton name="carry-desk-spreads" build={() => toCsv(
          ['symbol', 'kind', 'short_venue', 'short_symbol', 'short_apr', 'long_venue', 'long_symbol', 'long_apr', 'spread_apr', 'fees_fraction', 'break_even_days', 'solana_leg'],
          list.map((s) => [s.symbol, s.kind, s.short.market, s.short.symbol, s.short.apr, s.long.market, s.long.symbol, s.long.apr, s.spreadApr, s.feesFraction, s.breakEvenDays, s.solanaLeg]))} />
      </div>
      <div className="tablewrap board">
        <table className="grid">
          <thead>
            <tr>
              <th>Asset</th><th>Short on</th><th>Long on</th>
              <th className="r">Spread APR</th><th className="r hide-sm">Fees (4 fills)</th><th className="r hide-sm">Break-even</th>
              <th className="r">Net, {days}d</th>
            </tr>
          </thead>
          <tbody>
            {list.map((s) => {
              const net = size * (s.spreadApr * days / 365 - s.feesFraction);
              return (
                <tr key={s.key} onClick={() => props.onOpen(s.key, `${s.short.exchangeId}:${s.short.symbol}`)}>
                  <td><span className="sym">{s.symbol}</span> <span className={`chip k-${s.kind}`}>{s.kind === 'crypto' ? 'Crypto' : s.kind === 'etf' ? 'ETF' : s.kind === 'commodity' ? 'Gold' : 'Stock'}</span></td>
                  <td>{venueName(s.short.market)}{s.short.solana && <span className="chip sol">Solana</span>} <span className="small mono">{pct(s.short.apr, 1)}</span></td>
                  <td>{venueName(s.long.market)}{s.long.solana && <span className="chip sol">Solana</span>} <span className={`small mono ${s.long.apr < 0 ? 'neg' : 'muted'}`}>{pct(s.long.apr, 1)}</span></td>
                  <td className="r"><strong>{pct(s.spreadApr, 1)}</strong></td>
                  <td className="r hide-sm">{bps(s.feesFraction)}</td>
                  <td className="r hide-sm">{s.breakEvenDays.toFixed(1)} d</td>
                  <td className={`r ${net >= 0 ? 'pos' : 'neg'}`}>{usd(net, { signed: true })}</td>
                </tr>
              );
            })}
            {!list.length && <tr><td colSpan={7} className="muted">No spread between two ranked venues right now.</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="muted small">
        Net = size × (spread APR × days / 365 − fees), at today's rates held constant; taker fees at the base tier on both venues, opening and closing.
        Funding resets every interval and spreads often close within days. <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">Data by CoinGecko</a>.
      </p>
    </section>
  );
}
