import { useEffect, useMemo, useState } from 'react';
import type { AssetRow } from '../../shared/types.ts';
import { api } from './api.ts';
import { ago, pct, price, signedPct, tone, usd } from './format.ts';
import { AssetPanel } from './AssetPanel.tsx';
import { WalletBar, type Wallet } from './Wallet.tsx';
import { CallLog } from './CallLog.tsx';
import { Highlights } from './Highlights.tsx';
import { FundingMap } from './FundingMap.tsx';
import { Spreads } from './Spreads.tsx';
import { Method } from './Method.tsx';
import { CsvButton, FundingBar, Icon, Schedule, SkeletonRows, ThemeToggle, useNow } from './ui.tsx';
import { venueName } from './venue-name.ts';
import { toCsv } from '../../shared/csv.ts';

type Page = 'desk' | 'map' | 'spreads' | 'method';
const PAGES: { id: Page; label: string }[] = [
  { id: 'desk', label: 'Carry desk' },
  { id: 'map', label: 'Funding map' },
  { id: 'spreads', label: 'Venue spreads' },
  { id: 'method', label: 'Method' },
];
const pageFromHash = (): Page => {
  const h = location.hash.replace(/^#\/?/, '');
  return (PAGES.find((p) => p.id === h)?.id ?? 'desk');
};

type Filter = 'all' | 'crypto' | 'tradfi';
type SortKey = 'best' | 'oiw' | 'premium' | 'oi';

export function App() {
  const [rows, setRows] = useState<AssetRow[]>([]);
  const [at, setAt] = useState(0);
  const [error, setError] = useState('');
  const [meta, setMeta] = useState<{ dataSource: string; plan: string }>();
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState<SortKey>('best');
  const [solanaOnly, setSolanaOnly] = useState(false);
  const [open, setOpen] = useState<{ key: string; sizeUsd?: number; mint?: string; venueKey?: string }>();
  const [page, setPage] = useState<Page>(pageFromHash);

  useEffect(() => {
    const on = () => setPage(pageFromHash());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  const openAsset = (key: string, venueKey?: string) => setOpen({ key, venueKey });
  const [wallet, setWallet] = useState<Wallet>();
  const [showCalls, setShowCalls] = useState(false);

  useEffect(() => {
    api.meta().then(setMeta).catch(() => {});
    let alive = true;
    const load = () =>
      api.assets()
        .then((d) => { if (alive) { setRows(d.rows); setAt(d.at); setError(''); } })
        .catch((e) => alive && setError(e.message));
    load();
    const id = setInterval(load, 60_000);
    return () => { alive = false; clearInterval(id); };
  }, []);

  const shown = useMemo(() => {
    const f = rows.filter((r) => filter === 'all' || (filter === 'crypto' ? r.kind === 'crypto' : r.kind !== 'crypto'));
    const best = (r: AssetRow) => (solanaOnly ? r.bestSolana?.apr : r.best?.apr) ?? -Infinity;
    const key: Record<SortKey, (r: AssetRow) => number> = {
      best,
      oiw: (r) => (Number.isFinite(r.oiWeightedApr) ? r.oiWeightedApr : -Infinity),
      premium: (r) => Math.abs(r.spot[0]?.premium ?? 0),
      oi: (r) => r.totalOiUsd,
    };
    return [...f].sort((a, b) => key[sort](b) - key[sort](a));
  }, [rows, filter, sort, solanaOnly]);

  const openRow = rows.find((r) => r.key === open?.key);

  return (
    <div className="app">
      <header className="rail">
        <div className="wrap rail-inner">
          <a className="brand" href="#/" aria-label="Carry Desk, home">
            <span className="logo"><Icon.Logo /></span>
            <span>
              <h1>Carry Desk</h1>
              <span className="brand-sub">Funding carry, spot leg on Solana</span>
            </span>
          </a>
          <nav className="tabs" aria-label="Pages">
            {PAGES.map((p) => (
              <a key={p.id} href={`#/${p.id === 'desk' ? '' : p.id}`} className={page === p.id ? 'on' : ''} aria-current={page === p.id ? 'page' : undefined}>{p.label}</a>
            ))}
          </nav>
          <div className="rail-right">
            <WalletBar wallet={wallet} onWallet={setWallet} onPlan={(key, sizeUsd, mint) => setOpen({ key, sizeUsd, mint })} />
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main className="wrap">
      {page === 'map' && <FundingMap onOpen={openAsset} />}
      {page === 'spreads' && <Spreads onOpen={openAsset} />}
      {page === 'method' && <Method />}

      {page === 'desk' && (<>

      <section className="deskhead">
        <div>
          <p className="trade">
            <span><span className="leg-dir long">Long</span> the token on Solana</span>
            <span className="op" aria-hidden>+</span>
            <span><span className="leg-dir short">Short</span> the same asset's perp</span>
            <span className="op" aria-hidden>=</span>
            <span className="out">funding, without the price risk</span>
          </p>
          <p className="lede">When funding is positive, longs pay shorts at every interval. The board shows who pays most, how often,
            and what is left after Solana swap costs and perp fees, for crypto and tokenized stocks.</p>
        </div>
        <UtcClock />
      </section>

      {rows.length > 0 && <Highlights rows={rows} onOpen={(key) => setOpen({ key })} />}

      <div className="toolbar">
        <div className="seg" role="tablist" aria-label="Asset type">
          {(['all', 'crypto', 'tradfi'] as Filter[]).map((f) => (
            <button key={f} role="tab" aria-selected={filter === f} className={filter === f ? 'on' : ''} onClick={() => setFilter(f)}>
              {f === 'all' ? 'All' : f === 'crypto' ? 'Crypto' : 'Stocks, ETFs & gold'}
            </button>
          ))}
        </div>
        <label className="check">
          <input type="checkbox" checked={solanaOnly} onChange={(e) => setSolanaOnly(e.target.checked)} />
          Both legs on Solana
        </label>
        <label className="sortby">
          Sort
          <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
            <option value="best">Best funding APR</option>
            <option value="oiw">Market-wide funding</option>
            <option value="premium">Largest premium</option>
            <option value="oi">Open interest</option>
          </select>
        </label>
        <CsvButton name="carry-desk-assets" build={() => toCsv(
          ['symbol', 'name', 'kind', 'best_venue', 'best_apr', 'best_solana_venue', 'best_solana_apr', 'oi_weighted_apr', 'median_apr', 'total_oi_usd', 'solana_token', 'solana_price_per_unit', 'premium', 'pool', 'dex'],
          shown.map((r) => [r.symbol, r.name, r.kind, r.best?.market, r.best?.apr, r.bestSolana?.market, r.bestSolana?.apr, r.oiWeightedApr, r.medianApr, r.totalOiUsd,
            r.spot[0]?.symbol, r.spot[0] ? (r.spot[0].pricePerUnit ?? r.spot[0].pool.priceUsd) : undefined, r.spot[0]?.premium, r.spot[0]?.pool.address, r.spot[0]?.pool.dex]))} />
        <span className="muted small grow-right live">{at ? `Updated ${ago(at)}` : 'Loading'}</span>
      </div>

      {error && <div className="banner bad">Could not load market data: {error}</div>}
      {!rows.length && !error && (<>
        <p className="muted small">Loading perps and Solana pools from CoinGecko. The first load can take a minute without an API key.</p>
        <SkeletonRows cols={5} />
      </>)}

      {rows.length > 0 && (
        <div className="tablewrap board">
          <table className="grid">
            <thead>
              <tr>
                <th>Asset</th>
                <th className="hide-sm">Underlying market</th>
                <th className="r">Solana spot</th>
                <th className="r" title="Solana price over the median perp index price">Premium</th>
                <th className="r hide-sm" title="Open-interest-weighted funding APR across liquid venues with a known funding interval">Market funding</th>
                <th className="r">{solanaOnly ? 'Best on Solana' : 'Best venue'}</th>
                <th className="hide-sm" title="Funding payments of the best venue over the next 24 hours, UTC-aligned">Pays</th>
                <th className="r hide-sm">Perps</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => {
                const leg = r.spot[0];
                const best = solanaOnly ? r.bestSolana : r.best;
                return (
                  <tr key={r.key} onClick={() => setOpen({ key: r.key })} className={open?.key === r.key ? 'sel' : ''} tabIndex={0}
                    onKeyDown={(e) => e.key === 'Enter' && setOpen({ key: r.key })}>
                    <td>
                      <div className="asset">
                        <span className="sym">{r.symbol}</span>
                        <span className="muted hide-sm">{r.name}</span>
                        <span className={`chip k-${r.kind}`}>{r.kind === 'crypto' ? 'Crypto' : r.kind === 'etf' ? 'ETF' : r.kind === 'commodity' ? 'Gold' : 'Stock'}</span>
                      </div>
                    </td>
                    <td className="hide-sm small"><span className={`dot s-${r.market.session}`} />{r.market.label}</td>
                    <td className="r">
                      {leg ? (<><span className="cell-main">{price(leg.pool.priceUsd)}</span>
                        <span className="cell-sub">{leg.symbol} · {usd(leg.pool.reserveUsd, { compact: true })} pool</span></>) : '–'}
                    </td>
                    <td className={`r ${Math.abs(leg?.premium ?? 0) > 0.005 ? 'warn' : ''}`}>{leg ? signedPct(leg.premium) : '–'}</td>
                    <td className={`r hide-sm ${r.oiWeightedApr < 0 ? 'neg' : ''}`}>{pct(r.oiWeightedApr, 1)}</td>
                    <td className="r">
                      {best ? (<><div className="apr-cell"><FundingBar apr={best.apr} /><span className={`apr-val ${best.apr < 0 ? 'neg' : ''}`}>{pct(best.apr, 1)}</span></div>
                        <div className="cell-sub">{venueName(best.market)}{best.solana && !solanaOnly && <span className="chip sol">Solana</span>}</div></>) : <span className="muted">No liquid perp</span>}
                    </td>
                    <td className="hide-sm">{best ? <Schedule hours={best.intervalHours} compact /> : null}</td>
                    <td className="r hide-sm"><span title="liquid with known interval / total">{r.rankableCount}</span><span className="muted"> / {r.perpCount}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      </>)}

      {openRow && (
        <AssetPanel key={open!.key + (open!.sizeUsd ?? '') + (open!.venueKey ?? '')} row={openRow} initialSizeUsd={open!.sizeUsd} initialMint={open!.mint} initialVenueKey={open!.venueKey}
          onClose={() => setOpen(undefined)} />
      )}

      <footer className="foot">
        <p>
          <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">Data by CoinGecko</a>
          {meta ? `, ${meta.dataSource}` : ''}. Swap quotes by Jupiter. Wallet data from Solana RPC.{' '}
          <button className="linkish" onClick={() => setShowCalls((s) => !s)}>{showCalls ? 'Hide' : 'Show'} API calls</button>
        </p>
        <p className="muted small">
          Research tool, not investment advice. Funding changes every interval; past and current rates do not promise future ones.
          Rates from venues whose funding interval this app has not confirmed are shown but never ranked.
        </p>
        {showCalls && <CallLog />}
      </footer>
      </main>
    </div>
  );
}

/** Station clock: the board runs on UTC, the time funding settles on. */
function UtcClock() {
  const now = useNow();
  return (
    <div className="clock" aria-label="Current time in UTC">
      <strong>{new Date(now).toISOString().slice(11, 16)}</strong>
      <span>UTC · {new Date(now).toUTCString().slice(0, 11)}</span>
    </div>
  );
}
