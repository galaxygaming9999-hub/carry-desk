import { useEffect, useMemo, useState } from 'react';
import type { AssetDetail, AssetRow, PerpRow, QuoteResult } from '../../shared/types.ts';
import { carry, shortLiquidationMove, touchProbability } from '../../shared/carry.ts';
import { api } from './api.ts';
import { bps, pct, price, signedPct, tone, usd } from './format.ts';
import { Sparkline } from './Sparkline.tsx';
import { Icon, Schedule } from './ui.tsx';
import { Replay } from './Replay.tsx';
import { BuyLeg } from './BuyLeg.tsx';
import { venueName } from './venue-name.ts';

const perpKey = (p: PerpRow) => `${p.exchangeId}:${p.symbol}`;

const SOURCE_LABEL: Record<string, string> = {
  'venue-api': 'from venue API',
  checked: 'checked vs venue',
  assumed: 'assumed',
};

export function AssetPanel(props: { row: AssetRow; initialSizeUsd?: number; initialMint?: string; initialVenueKey?: string; onClose: () => void }) {
  const { row, onClose } = props;
  const [detail, setDetail] = useState<AssetDetail>();
  const [err, setErr] = useState('');
  const [venueKey, setVenueKey] = useState<string>();
  const [mint, setMint] = useState(props.initialMint ?? row.spot[0]?.mint);
  const [size, setSize] = useState(props.initialSizeUsd ?? 10_000);
  const [days, setDays] = useState(30);
  const [lev, setLev] = useState(2);
  const [mmr, setMmr] = useState(1);
  const [showAll, setShowAll] = useState(false);
  const [q, setQ] = useState<QuoteResult>();
  const [qErr, setQErr] = useState('');
  const [qBusy, setQBusy] = useState(false);
  const [fh, setFh] = useState<{ key: string; points: { t: number; apr: number }[]; source: string | null }>();
  const [rateBasis, setRateBasis] = useState<'now' | 'avg7'>('now');

  useEffect(() => {
    setDetail(undefined); setErr('');
    api.asset(row.key).then((d) => {
      setDetail(d);
      const wanted = props.initialVenueKey ? d.perps.find((p) => perpKey(p) === props.initialVenueKey) : undefined;
      const pick = wanted ?? d.perps.filter((p) => p.rankable && p.solana).sort((a, b) => b.apr - a.apr)[0]
        ?? d.perps.filter((p) => p.rankable).sort((a, b) => b.apr - a.apr)[0]
        ?? d.perps[0];
      if (pick) setVenueKey(perpKey(pick));
    }).catch((e) => setErr(e.message));
  }, [row.key]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // Jupiter round trip for the chosen size, debounced.
  useEffect(() => {
    if (!mint || !(size >= 10)) return;
    setQBusy(true); setQErr('');
    const id = setTimeout(() => {
      api.quote(mint, size).then(setQ).catch((e) => { setQ(undefined); setQErr(e.message); }).finally(() => setQBusy(false));
    }, 600);
    return () => clearTimeout(id);
  }, [mint, size]);

  const leg = row.spot.find((s) => s.mint === mint) ?? row.spot[0];
  const perps = detail?.perps ?? [];
  const perp = perps.find((p) => perpKey(p) === venueKey);
  const listed = showAll ? perps : perps.filter((p) => p.rankable || perpKey(p) === venueKey);

  // 7 days of settled funding for the chosen market, from the venue's own API where it has one.
  useEffect(() => {
    if (!perp) return;
    const key = perpKey(perp);
    let alive = true;
    api.fundingHistory(perp.exchangeId, perp.symbol)
      .then((r) => alive && setFh({ key, ...r }))
      .catch(() => alive && setFh({ key, points: [], source: null }));
    return () => { alive = false; };
  }, [perp?.exchangeId, perp?.symbol]);

  const venueHist = fh && perp && fh.key === perpKey(perp) ? fh : undefined;
  const h7 = useMemo(() => {
    const a = venueHist?.points.map((p) => p.apr) ?? [];
    if (a.length < 2) return undefined;
    return {
      mean: a.reduce((x, y) => x + y, 0) / a.length,
      min: Math.min(...a), max: Math.max(...a),
      negShare: a.filter((x) => x < 0).length / a.length,
      n: a.length,
    };
  }, [venueHist]);

  const useAvg = rateBasis === 'avg7' && !!h7;
  const ratePct = perp ? (useAvg ? (h7!.mean / (24 * 365)) * perp.intervalHours * 100 : perp.fundingRatePct) : NaN;
  const rateApr = perp ? (useAvg ? h7!.mean : perp.apr) : NaN;

  const result = useMemo(() => {
    if (!perp || !leg) return undefined;
    const roundTrip = q && q.mint === leg.mint ? q.roundTrip : NaN;
    return carry({
      notionalUsd: size, holdDays: days,
      fundingRatePct: ratePct, fundingIntervalHours: perp.intervalHours,
      spotRoundTripCost: roundTrip, perpTakerFee: perp.takerFee,
      entrySpread: (leg.pricePerUnit ?? leg.pool.priceUsd) / perp.price - 1,
    });
  }, [perp, leg, q, size, days, ratePct]);

  const liqMove = shortLiquidationMove(lev, mmr / 100);
  const touch = detail ? touchProbability(liqMove, detail.dailyVol, days) : NaN;

  const hist = useMemo(() => {
    const h = detail?.history ?? [];
    const venue = venueKey ? h.map((s) => ({ t: s.t, v: s.venues[venueKey] })).filter((x) => Number.isFinite(x.v)) : [];
    const vals = venue.map((x) => x.v);
    return {
      market: h.filter((s) => Number.isFinite(s.oiWeightedApr)).map((s) => ({ t: s.t, v: s.oiWeightedApr })),
      venue,
      spanH: h.length ? (h[h.length - 1].t - h[0].t) / 3_600_000 : 0,
      min: vals.length ? Math.min(...vals) : NaN,
      max: vals.length ? Math.max(...vals) : NaN,
      negShare: vals.length ? vals.filter((v) => v < 0).length / vals.length : NaN,
    };
  }, [detail, venueKey]);

  const closedWarning = row.kind !== 'crypto' && row.market.session !== 'open';

  return (
    <div className="overlay" onClick={onClose}>
      <aside className="panel" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={`${row.symbol} carry`}>
        <header className="panel-head">
          <div>
            <h2><span className="sym">{row.symbol}</span> <span className="name">{row.name}</span></h2>
            <p>
              Reference {price(row.referencePrice)} · {row.referenceSource} · <span className={`dot s-${row.market.session}`} />{row.market.label}
            </p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><Icon.Close /></button>
        </header>
        <div className="panel-body">

        {closedWarning && (
          <div className="banner warnbox">
            <strong>The underlying market is not in regular hours.</strong> Index prices of stock perps can be stale now,
            and the tokenized price can move away from them and gap when the market opens
            {row.market.nextOpen ? ` (next open in ${((row.market.nextOpen - Date.now()) / 3_600_000).toFixed(1)}h)` : ''}.
            Premiums and basis shown now are less reliable than during market hours.
          </div>
        )}

        {err && <div className="banner bad">{err}</div>}

        <section>
          <h3 className="step"><span className="step-no" aria-hidden>1</span>Spot leg on Solana</h3>
          <div className="tablewrap">
          <table className="grid compact">
            <thead><tr><th>Token</th><th className="hide-sm">Issuer</th><th>Main pool</th><th className="r">Price</th><th className="r">Premium</th><th className="r">Pool size</th><th className="r hide-sm">24h volume</th></tr></thead>
            <tbody>
              {row.spot.map((s) => (
                <tr key={s.mint} className={s.mint === mint ? 'sel' : ''} onClick={() => setMint(s.mint)}>
                  <td><input type="radio" checked={s.mint === mint} onChange={() => setMint(s.mint)} aria-label={s.symbol} /> {s.symbol}</td>
                  <td className="muted hide-sm">{s.issuer ?? '–'}</td>
                  <td className="muted">{s.pool.name} · {s.pool.dex}</td>
                  <td className="r">{price(s.pool.priceUsd)}{s.multiplier && Math.abs(s.multiplier - 1) > 1e-9 && (
                    <span className="cell-sub" title={`Token-2022 multiplier read on-chain: one token stands for ${s.multiplier.toFixed(6)} shares after dividends. Premium uses the price per share.`}>
                      {price(s.pricePerUnit)} per share, ×{s.multiplier.toFixed(4)}</span>)}
                    {s.multiplier === undefined && <span className="cell-sub warn">multiplier unread</span>}</td>
                  <td className={`r ${Math.abs(s.premium) > 0.005 ? 'warn' : ''}`}>{signedPct(s.premium)}</td>
                  <td className="r">{usd(s.pool.reserveUsd, { compact: true })}</td>
                  <td className="r hide-sm">{usd(s.pool.volume24hUsd, { compact: true })}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
          {detail && detail.closes.length > 1 && (
            <div className="chartrow">
              <Sparkline points={detail.closes.map((c) => ({ t: c.t, v: c.c }))} height={72} label="Solana spot price, hourly" format={(v) => price(v)} />
              <span className="muted small">7 days, hourly · daily volatility {pct(detail.dailyVol, 2)} · {detail.volSource}</span>
            </div>
          )}
        </section>

        <section>
          <div className="sec-head">
            <h3 className="step"><span className="step-no" aria-hidden>2</span>Short leg: funding by venue</h3>
            <label className="check small"><input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} />
              Show all {perps.length} markets</label>
          </div>
          {!detail && !err && <p className="muted">Loading perps…</p>}
          {detail && (
            <div className="tablewrap tall">
              <table className="grid compact">
                <thead><tr><th>Venue</th><th>Market</th><th className="r">Funding</th><th>Pays (next 24h)</th><th className="r">APR</th><th className="r" title="Perp price over its index">Basis</th><th className="r">Open interest</th><th>Notes</th></tr></thead>
                <tbody>
                  {listed.map((p) => (
                    <tr key={perpKey(p)} className={`${perpKey(p) === venueKey ? 'sel' : ''} ${p.rankable ? '' : 'dim'}`} onClick={() => setVenueKey(perpKey(p))}>
                      <td><strong>{venueName(p.market)}</strong>{p.solana && <span className="chip sol">Solana</span>}</td>
                      <td className="mono small">{p.symbol}</td>
                      <td className="r">{p.fundingRatePct.toFixed(5)}%</td>
                      <td><div className="sched-cell"><Schedule hours={p.intervalHours} compact /><span className={`chip src-${p.intervalSource}`}>{SOURCE_LABEL[p.intervalSource]}</span></div></td>
                      <td className={`r ${tone(p.apr)}`}>{pct(p.apr, 1)}</td>
                      <td className="r">{signedPct(p.basis, 3)}</td>
                      <td className="r">{usd(p.openInterestUsd, { compact: true })}</td>
                      <td className="muted small">{p.flags.join(', ')}</td>
                    </tr>
                  ))}
                  {!listed.length && <tr><td colSpan={8} className="muted">No liquid market with a known funding interval. Tick “Show all markets”.</td></tr>}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="calc">
          <h3 className="step"><span className="step-no" aria-hidden>3</span>What the carry pays</h3>
          <div className="inputs">
            <label>Size (USD)<input type="number" min={10} step={100} value={size} onChange={(e) => setSize(Number(e.target.value))} /></label>
            <label>Hold (days)<input type="number" min={1} max={365} value={days} onChange={(e) => setDays(Math.max(1, Number(e.target.value)))} /></label>
            <label>Short leverage<input type="number" min={1} max={20} step={0.5} value={lev} onChange={(e) => setLev(Math.max(1, Number(e.target.value)))} /></label>
            <label title="Maintenance margin of the venue; check the venue's docs for this market">Maint. margin %<input type="number" min={0} max={20} step={0.1} value={mmr} onChange={(e) => setMmr(Number(e.target.value))} /></label>
            <label title="Funding rate used for the projection">Funding rate
              <select value={rateBasis} onChange={(e) => setRateBasis(e.target.value as 'now' | 'avg7')}>
                <option value="now">Today's rate</option>
                <option value="avg7" disabled={!h7}>7-day average{h7 ? '' : ' (no history)'}</option>
              </select>
            </label>
          </div>
          {perp && leg ? (
            <>
              <p className="muted small">
                Long {leg.symbol} on Solana, short {perp.symbol} on {perp.market}
                {!perp.rankable && <strong className="neg"> · this market is flagged: {perp.flags.join(', ')}</strong>}
              </p>
              <dl className="waterfall">
                <dt>Funding at {useAvg ? 'the 7-day average' : "today's"} rate ({pct(rateApr, 2)} APR, {days} days)</dt>
                <dd className={tone(result?.fundingUsd ?? NaN)}>{usd(result?.fundingUsd ?? NaN, { signed: true })}</dd>
                <dt>Solana round trip (buy, then sell) via Jupiter
                  {q && q.mint === leg.mint && <span className="muted small"> · {bps(q.roundTrip)} · {q.route.join(', ')}</span>}
                  {qBusy && <span className="muted small"> · quoting…</span>}
                  {qErr && <span className="neg small"> · {qErr}</span>}
                </dt>
                <dd className="neg">{usd(-(result?.spotCostUsd ?? NaN))}</dd>
                <dt>Perp fees (open and close at {bps(perp.takerFee)} taker)</dt>
                <dd className="neg">{usd(-(result?.perpFeesUsd ?? NaN))}</dd>
                <dt className="total">Net if the spot/perp gap stays at {signedPct((leg.pricePerUnit ?? leg.pool.priceUsd) / perp.price - 1, 3)}</dt>
                <dd className={`total ${tone(result?.netIfGapStaysUsd ?? NaN)}`}>{usd(result?.netIfGapStaysUsd ?? NaN, { signed: true })}<span className="muted small"> · {pct(result?.netAprIfGapStays ?? NaN, 1)} APR</span></dd>
                <dt>…if the gap closes by exit</dt>
                <dd className={tone(result?.netIfGapClosesUsd ?? NaN)}>{usd(result?.netIfGapClosesUsd ?? NaN, { signed: true })}<span className="muted small"> · {pct(result?.netAprIfGapCloses ?? NaN, 1)} APR</span></dd>
              </dl>
              <p className="muted small">
                {Number.isFinite(result?.breakEvenDays ?? NaN)
                  ? `Fees are paid back after ${result!.breakEvenDays.toFixed(1)} days of funding at this rate.`
                  : 'Funding is negative or zero here: shorts pay, so this carry loses money unless funding turns.'}
                {' '}Funding is reset every {perp.intervalHours}h and assumed constant here; it will not be.
                {h7 && !useAvg && Math.abs(h7.mean - perp.apr) > 0.05 && (
                  <strong className="warn"> Today's rate is far from the 7-day average ({pct(h7.mean, 1)}); try the average.</strong>
                )}
              </p>
              <Replay assetKey={row.key} perp={perp} mint={leg.mint} sizeUsd={size} spotRoundTrip={q && q.mint === leg.mint ? q.roundTrip : NaN} />
              <BuyLeg mint={leg.mint} symbol={leg.symbol} sizeUsd={size} />
            </>
          ) : <p className="muted">Pick a venue above.</p>}
        </section>

        <section>
          <h3 className="step"><span className="step-no" aria-hidden>4</span>Risk</h3>
          <div className="risks">
            <div className="risk">
              <h4>Liquidation of the short</h4>
              <p className="big">{pct(liqMove, 1)} rise</p>
              <p className="muted small">At {lev}x with {mmr}% maintenance margin. The spot leg gains the same, but it sits on Solana, not on the venue, so you must top up margin in time.</p>
              <p className="small">Chance of touching it within {days} days: <strong className={touch > 0.2 ? 'neg' : ''}>{pct(touch, 1)}</strong>
                <span className="muted"> (from {pct(detail?.dailyVol ?? NaN, 2)} daily volatility; ignores jumps)</span></p>
            </div>
            <div className="risk">
              <h4>Funding, last 7 days</h4>
              {h7 && venueHist ? (
                <>
                  <Sparkline points={venueHist.points.map((p) => ({ t: p.t, v: p.apr }))} height={52} zero label="Settled funding APR" format={(v) => pct(v, 1) + " APR"} />
                  <p className="small">Average <strong className={tone(h7.mean)}>{pct(h7.mean, 1)}</strong> APR · range {pct(h7.min, 0)} to {pct(h7.max, 0)} ·
                    shorts paid <strong className={h7.negShare > 0.25 ? 'neg' : ''}>{pct(h7.negShare, 0)}</strong> of the time</p>
                  <p className="muted small">{h7.n} settled fundings from the {venueHist.source}.</p>
                </>
              ) : hist.venue.length >= 2 ? (
                <>
                  <Sparkline points={hist.venue} height={52} zero label="Recorded funding APR" format={(v) => pct(v, 1) + " APR"} />
                  <p className="small">Range {pct(hist.min, 1)} to {pct(hist.max, 1)} APR · negative {pct(hist.negShare, 0)} of the time</p>
                  <p className="muted small">This venue publishes no history we read; the server has recorded CoinGecko's rate every 10 minutes for {hist.spanH.toFixed(1)}h.</p>
                </>
              ) : (
                <p className="small muted">{fh ? 'No funding history for this venue yet.' : 'Loading history…'}</p>
              )}
            </div>
            <div className="risk">
              <h4>Liquidity</h4>
              <p className="small">Your size is <strong>{pct(size / (leg?.pool.reserveUsd ?? NaN), 2)}</strong> of the main Solana pool and <strong>{pct(size / (perp?.openInterestUsd ?? NaN), 2)}</strong> of the venue's open interest.</p>
              {q && q.mint === leg?.mint && <p className="muted small">Jupiter price impact for the round trip: {pct(q.priceImpactPct, 3)}.</p>}
            </div>
            {row.kind !== 'crypto' && (
              <div className="risk">
                <h4>Tokenized asset</h4>
                <p className="small">{leg?.symbol} is issued by {leg?.issuer ?? 'an issuer'}. You hold a claim on the issuer, not the share itself. If the token depegs from {row.symbol}, the hedge does not cover it.</p>
                <p className="muted small">Perp funding on stocks reflects 24/7 trading of an asset that trades about 32 hours a week.</p>
              </div>
            )}
            {perp && perp.intervalSource === 'assumed' && (
              <div className="risk">
                <h4>Unconfirmed funding interval</h4>
                <p className="small">This app assumes {perp.intervalHours}h for {perp.market}. If the real interval differs, the APR is wrong by that ratio.</p>
              </div>
            )}
          </div>
        </section>
        <p className="muted small attribution">Perps, prices, pools and candles: <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">Data by CoinGecko</a>. Swap quotes: Jupiter. Balances: Solana RPC.</p>
        </div>
      </aside>
    </div>
  );
}
