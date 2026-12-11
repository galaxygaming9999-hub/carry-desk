import type { AssetRow } from '../../shared/types.ts';
import { signedPct } from './format.ts';
import { fmtFunding, useUnit } from './units.tsx';
import { venueName } from './venue-name.ts';
import { AssetLogo } from './AssetLogo.tsx';

interface Card { title: string; row: AssetRow; value: string; detail: string; tone?: string }

/** Four headline opportunities. Funding here is gross: costs are in the asset panel. */
export function Highlights(props: { rows: AssetRow[]; onOpen: (key: string) => void }) {
  const { rows, onOpen } = props;
  const { unit } = useUnit();
  const f = (apr: number) => fmtFunding(apr, unit);
  const max = <T,>(xs: T[], f: (x: T) => number) =>
    xs.filter((x) => Number.isFinite(f(x))).sort((a, b) => f(b) - f(a))[0];

  const cards: Card[] = [];
  const crypto = max(rows.filter((r) => r.kind === 'crypto'), (r) => r.best?.apr ?? NaN);
  if (crypto?.best) cards.push({ title: 'Top crypto funding', row: crypto, value: f(crypto.best.apr), detail: crypto.best.market });
  const tradfi = max(rows.filter((r) => r.kind !== 'crypto'), (r) => r.best?.apr ?? NaN);
  if (tradfi?.best) cards.push({ title: 'Top stock / RWA funding', row: tradfi, value: f(tradfi.best.apr), detail: tradfi.best.market });
  const sol = max(rows, (r) => r.bestSolana?.apr ?? NaN);
  if (sol?.bestSolana) cards.push({ title: 'Both legs on Solana', row: sol, value: f(sol.bestSolana.apr), detail: sol.bestSolana.market });
  const prem = max(rows.filter((r) => r.spot[0]), (r) => Math.abs(r.spot[0].premium));
  if (prem) cards.push({
    title: 'Widest Solana premium', row: prem, value: signedPct(prem.spot[0].premium),
    detail: `${prem.spot[0].symbol} vs perp index${prem.kind !== 'crypto' && prem.market.session !== 'open' ? ', US market closed' : ''}`,
    tone: 'warn',
  });

  if (!cards.length) return null;
  return (
    <ul className="leaders" aria-label="Leaders">
      {cards.map((c) => (
        <li key={c.title}>
          <button className="leader" onClick={() => onOpen(c.row.key)} title={`${c.title}: ${c.row.name} on ${venueName(c.detail)}`}>
            <span className="leader-label">{c.title}</span>
            <span className="leader-line">
              <AssetLogo row={c.row} size={18} />
              <span className="leader-sym">{c.row.symbol}</span>
              <span className={`leader-val ${c.tone === 'warn' ? 'warn' : 'pos'}`}>{c.value}</span>
            </span>
            <span className="leader-venue">{venueName(c.detail)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
