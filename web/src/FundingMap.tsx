import { useEffect, useState } from 'react';
import type { Matrix, Cell } from '../../shared/matrix.ts';
import { api } from './api.ts';
import { ago, pct, usd } from './format.ts';
import { venueName } from './venue-name.ts';

/** Diverging color for an APR, capped at +/-40%. Uses the theme's pos/neg colors via color-mix. */
function cellStyle(apr: number): React.CSSProperties {
  if (!Number.isFinite(apr)) return {};
  const w = Math.min(1, Math.abs(apr) / 0.4);
  const pctMix = Math.round(8 + w * 52);
  const c = apr >= 0 ? 'var(--pos)' : 'var(--neg)';
  return { background: `color-mix(in srgb, ${c} ${pctMix}%, var(--panel))` };
}

export function FundingMap(props: { onOpen: (key: string, venueKey?: string) => void }) {
  const [m, setM] = useState<Matrix & { at: number }>();
  const [err, setErr] = useState('');
  const [onlyKnown, setOnlyKnown] = useState(false);

  useEffect(() => {
    api.matrix().then(setM).catch((e) => setErr(e.message));
    const id = setInterval(() => api.matrix().then(setM).catch(() => {}), 60_000);
    return () => clearInterval(id);
  }, []);

  if (err) return <div className="banner bad">Could not load the funding map: {err}</div>;
  if (!m) return <div className="loading">Loading the funding map…</div>;

  const venues = onlyKnown ? m.venues.filter((v) => v.intervalSource !== 'assumed') : m.venues;
  const title = (c: Cell) =>
    `${venueName(c.market)} ${c.symbol}\nFunding ${c.fundingRatePct.toFixed(5)}% per ${c.intervalHours}h (${c.intervalSource})\n` +
    `APR ${pct(c.apr, 2)} · open interest ${usd(c.openInterestUsd, { compact: true })}` +
    (c.flags.length ? `\n${c.flags.join(', ')}` : '');

  return (
    <section className="page">
      <div className="page-head">
        <div>
          <h2>Funding map</h2>
          <p className="muted">Funding APR for every asset on every major venue, from CoinGecko derivatives data. Positive: longs pay shorts, so a short collects.
            Click a cell to plan the carry on that venue.</p>
        </div>
        <span className="muted small">Updated {ago(m.at)}</span>
      </div>
      <div className="toolbar">
        <label className="check"><input type="checkbox" checked={onlyKnown} onChange={(e) => setOnlyKnown(e.target.checked)} /> Only venues with a confirmed funding interval</label>
        <span className="legend">
          <span className="sw" style={cellStyle(-0.4)} /> −40% <span className="sw" style={cellStyle(0)} /> 0 <span className="sw" style={cellStyle(0.4)} /> +40%
          <span className="muted small"> · <i>italic</i> = interval assumed, not ranked</span>
        </span>
      </div>
      <div className="tablewrap map">
        <table className="grid compact heat">
          <thead>
            <tr>
              <th className="stick">Asset</th>
              {venues.map((v) => (
                <th key={v.exchangeId} className="r" title={`${v.market}: ${v.assets} assets, ${usd(v.totalOiUsd, { compact: true })} open interest, interval ${v.intervalSource}`}>
                  {venueName(v.market)}{v.solana && <span className="chip sol">SOL</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {m.rows.map((r) => (
              <tr key={r.key}>
                <th className="stick" scope="row" onClick={() => props.onOpen(r.key)}>
                  <span className="sym">{r.symbol}</span> <span className={`chip k-${r.kind}`}>{r.kind === 'crypto' ? 'Crypto' : r.kind === 'etf' ? 'ETF' : r.kind === 'commodity' ? 'Gold' : 'Stock'}</span>
                </th>
                {venues.map((v) => {
                  const c = r.cells[v.exchangeId];
                  if (!c) return <td key={v.exchangeId} className="r muted">·</td>;
                  return (
                    <td key={v.exchangeId} className={`r heatcell ${c.rankable ? '' : 'unranked'}`} style={cellStyle(c.apr)} title={title(c)}
                      onClick={() => props.onOpen(r.key, `${c.exchangeId}:${c.symbol}`)}>
                      {pct(c.apr, 1)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted small">Each cell is the venue's market with the most open interest for that asset. Markets with a contract-size mismatch, stale trades,
        a price far from the index, or coin margin are left out. <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">Data by CoinGecko</a>.</p>
    </section>
  );
}
