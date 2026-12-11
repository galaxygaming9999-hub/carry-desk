import { useMemo } from 'react';
import type { AssetRow } from '../../shared/types.ts';
import { nextPayment, useNow } from './ui.tsx';
import { fmtFunding, useUnit } from './units.tsx';
import { venueName } from './venue-name.ts';
import { AssetLogo } from './AssetLogo.tsx';

/**
 * Split-flap text: one tile per character. A tile is keyed by its character, so when a value changes only the
 * tiles that changed remount and play the flip. Screen readers get the plain string.
 */
export function Flap(props: { text: string; tone?: 'sign' | 'ink' | 'pos' | 'neg'; size?: 'sm' | 'md' | 'lg' }) {
  const { text, tone = 'ink', size = 'md' } = props;
  return (
    <span className={`flap flap-${size} flap-${tone}`} aria-label={text} role="text">
      {[...text].map((ch, i) => (
        <span key={`${i}:${ch}`} className={`flap-c${ch === ' ' ? ' sp' : ''}${/[:.%,]/.test(ch) ? ' punct' : ''}`} style={{ animationDelay: `${i * 28}ms` }} aria-hidden>{ch}</span>
      ))}
    </span>
  );
}

const hhmm = (t: number) => new Date(t).toISOString().slice(11, 16);
function status(ms: number) {
  const m = Math.round(ms / 60_000);
  if (m <= 10) return { text: 'Boarding', cls: 'boarding' };
  if (m < 60) return { text: `In ${m} min`, cls: '' };
  return { text: `In ${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}`, cls: 'later' };
}

/**
 * The desk's front board: the best-paying carries, ordered by when they next pay, like trains by departure time.
 * A short has to be open at the settlement moment to collect, so "Boarding" marks payments under ten minutes away.
 */
export function Departures(props: { rows: AssetRow[]; onOpen: (key: string) => void; solanaOnly: boolean }) {
  const { rows, onOpen, solanaOnly } = props;
  const now = useNow();
  const { unit } = useUnit();

  const list = useMemo(() => rows
    .map((r) => ({ r, b: solanaOnly ? r.bestSolana : r.best }))
    .filter((x) => x.b && x.b.apr > 0 && x.b.intervalHours)
    .sort((a, b) => b.b!.apr - a.b!.apr)
    .slice(0, 7), [rows, solanaOnly]);

  const board = list
    .map((x) => ({ ...x, at: nextPayment(x.b!.intervalHours!, now) }))
    .sort((a, b) => a.at - b.at || b.b!.apr - a.b!.apr);

  return (
    <section className="board-panel" aria-labelledby="dep-title">
      <header className="board-top">
        <div>
          <h2 id="dep-title">Departures</h2>
          <p>Next funding payments on the best-paying carries{solanaOnly ? ', both legs on Solana' : ''}</p>
        </div>
        <div className="board-clock" title="Funding settles on UTC">
          <Flap text={hhmm(now)} tone="sign" size="lg" />
          <span>UTC</span>
        </div>
      </header>
      <table className="board-table">
        <thead>
          <tr><th>Pays</th><th>Asset</th><th className="hide-xs">Venue</th><th className="r">{unit === 'apr' ? 'APR' : unit === '8h' ? 'Per 8h' : 'Per 8h'}</th><th className="r">Status</th></tr>
        </thead>
        <tbody>
          {board.map(({ r, b, at }) => {
            const s = status(at - now);
            return (
              <tr key={r.key} onClick={() => onOpen(r.key)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && onOpen(r.key)}
                title={`${r.name}: ${venueName(b!.market)} pays every ${b!.intervalHours}h. Next at ${hhmm(at)} UTC (assuming UTC-aligned settlements).`}>
                <td><Flap text={hhmm(at)} /></td>
                <td>
                  <span className="board-asset"><AssetLogo row={r} size={20} /><Flap text={r.symbol.slice(0, 5).padEnd(5, ' ')} /></span>
                </td>
                <td className="hide-xs"><span className="board-venue">{venueName(b!.market)}</span><span className="board-every">every {b!.intervalHours}h</span></td>
                <td className="r"><Flap text={fmtFunding(b!.apr, unit)} tone="sign" /></td>
                <td className={`r board-status ${s.cls}`}>{s.text}</td>
              </tr>
            );
          })}
          {!board.length && <tr><td colSpan={5} className="board-empty">No paying carry right now.</td></tr>}
        </tbody>
      </table>
      <p className="board-foot">Gross funding before swap costs and fees · times assume UTC-aligned settlement · select a row for the net carry</p>
    </section>
  );
}
