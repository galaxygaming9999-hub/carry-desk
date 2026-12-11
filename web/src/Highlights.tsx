import type { AssetRow } from '../../shared/types.ts';
import { pct, signedPct } from './format.ts';
import { venueName } from './venue-name.ts';

interface Card { title: string; row: AssetRow; value: string; detail: string; tone?: string }

/** Four headline opportunities. Funding here is gross: costs are in the asset panel. */
export function Highlights(props: { rows: AssetRow[]; onOpen: (key: string) => void }) {
  const { rows, onOpen } = props;
  const max = <T,>(xs: T[], f: (x: T) => number) =>
    xs.filter((x) => Number.isFinite(f(x))).sort((a, b) => f(b) - f(a))[0];

  const cards: Card[] = [];
  const crypto = max(rows.filter((r) => r.kind === 'crypto'), (r) => r.best?.apr ?? NaN);
  if (crypto?.best) cards.push({ title: 'Top crypto funding', row: crypto, value: pct(crypto.best.apr, 1), detail: crypto.best.market });
  const tradfi = max(rows.filter((r) => r.kind !== 'crypto'), (r) => r.best?.apr ?? NaN);
  if (tradfi?.best) cards.push({ title: 'Top stock / RWA funding', row: tradfi, value: pct(tradfi.best.apr, 1), detail: tradfi.best.market });
  const sol = max(rows, (r) => r.bestSolana?.apr ?? NaN);
  if (sol?.bestSolana) cards.push({ title: 'Both legs on Solana', row: sol, value: pct(sol.bestSolana.apr, 1), detail: sol.bestSolana.market });
  const prem = max(rows.filter((r) => r.spot[0]), (r) => Math.abs(r.spot[0].premium));
  if (prem) cards.push({
    title: 'Widest Solana premium', row: prem, value: signedPct(prem.spot[0].premium),
    detail: `${prem.spot[0].symbol} vs perp index${prem.kind !== 'crypto' && prem.market.session !== 'open' ? ', US market closed' : ''}`,
    tone: 'warn',
  });

  if (!cards.length) return null;
  return (
    <>
      <div className="departures" aria-label="Top of the board">
        {cards.map((c) => (
          <button key={c.title} className="dep" onClick={() => onOpen(c.row.key)}>
            <span className="dep-label">{c.title}</span>
            <span className="dep-sym">{c.row.symbol}</span>
            <span className={`dep-val ${c.tone === 'warn' ? 'warn' : ''}`}>{c.value}</span>
            <span className="dep-venue">{venueName(c.detail)}</span>
          </button>
        ))}
      </div>
      <p className="muted small dep-note">Gross funding before swap costs and fees. Open an asset for the net carry.</p>
    </>
  );
}
