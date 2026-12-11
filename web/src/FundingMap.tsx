import { useEffect, useState } from 'react';
import type { Matrix, Cell } from '../../shared/matrix.ts';
import { api } from './api.ts';
import { ago, pct, usd } from './format.ts';
import { venueName } from './venue-name.ts';
import { CsvButton } from './ui.tsx';
import { toCsv } from '../../shared/csv.ts';
import { UnitToggle, fmtFunding, useUnit } from './units.tsx';

/**
 * Diverging fill (dataviz skill): blue pole when shorts are paid, red when they pay, neutral gray at zero.
 * Linear in APR up to the +/-40% cap. Cells past 55% of the cap carry white text so the label stays readable.
 */
const CAP = 0.4;
const weight = (apr: number) => Math.min(1, Math.abs(apr) / CAP);
function cellStyle(apr: number): React.CSSProperties {
  if (!Number.isFinite(apr)) return {};
  const pole = apr >= 0 ? 'var(--div-pos)' : 'var(--div-neg)';
  return { background: `color-mix(in oklab, ${pole} ${Math.round(weight(apr) * 100)}%, var(--div-mid))` };
}

export function FundingMap(props: { onOpen: (key: string, venueKey?: string) => void }) {
  const [m, setM] = useState<Matrix & { at: number }>();
  const [err, setErr] = useState('');
  const [onlyKnown, setOnlyKnown] = useState(false);
  const { unit } = useUnit();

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
        <CsvButton name="carry-desk-funding-map" build={() => toCsv(
          ['asset', 'kind', 'venue', 'symbol', 'apr', 'funding_rate_pct', 'interval_hours', 'interval_source', 'open_interest_usd', 'taker_fee', 'solana', 'ranked', 'flags'],
          m.rows.flatMap((r) => venues.flatMap((v) => { const c = r.cells[v.exchangeId]; return c ? [[r.symbol, r.kind, c.market, c.symbol, c.apr, c.fundingRatePct, c.intervalHours, c.intervalSource, c.openInterestUsd, c.takerFee, c.solana, c.rankable, c.flags.join('; ')]] : []; })))} />
        <span className="legend" aria-label="Color scale from minus 40 to plus 40 percent APR">
          <span>Shorts pay</span><span className="ramp-wrap"><span className="ramp" /><span className="ramp-ticks"><span>−40%</span><span>0</span><span>+40%</span></span></span><span>Shorts paid</span>
        </span>
        <UnitToggle />
        <span className="muted small"><i>Italic with *</i>: funding interval not confirmed, so the APR may be off and the market is never ranked.</span>
      </div>
      <div className="tablewrap map">
        <table className="grid compact heat">
          <thead>
            <tr>
              <th className="stick">Asset</th>
              {venues.map((v) => (
                <th key={v.exchangeId} className="r" title={`${v.market}: ${v.assets} assets, ${usd(v.totalOiUsd, { compact: true })} open interest, interval ${v.intervalSource}`}>
                  {venueName(v.market).replace(/\s*\(Solana\)$/, '').replace('Perpetuals V2', '')}{v.solana && <span className="chip sol">Solana</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {m.rows.map((r) => (
              <tr key={r.key}>
                <th className="stick" scope="row" onClick={() => props.onOpen(r.key)}>
                  <span className="sym">{r.symbol}</span> <span className="muted small">{r.kind === 'crypto' ? 'Crypto' : r.kind === 'etf' ? 'ETF' : r.kind === 'commodity' ? 'Gold' : 'Stock'}</span>
                </th>
                {venues.map((v) => {
                  const c = r.cells[v.exchangeId];
                  if (!c) return <td key={v.exchangeId} className="r empty" aria-label="not listed">–</td>;
                  return (
                    <td key={v.exchangeId} className={`r heatcell ${c.rankable ? '' : 'unranked'} ${weight(c.apr) > 0.55 ? 'strong' : ''}`} style={cellStyle(c.apr)} title={title(c)}
                      onClick={() => props.onOpen(r.key, `${c.exchangeId}:${c.symbol}`)}>
                      {fmtFunding(c.apr, unit)}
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
