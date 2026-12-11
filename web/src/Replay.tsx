import { useEffect, useMemo, useState } from 'react';
import { backtest } from '../../shared/backtest.ts';
import type { PerpRow } from '../../shared/types.ts';
import { api, type BacktestData } from './api.ts';
import { pct, signedPct, usd } from './format.ts';
import { Sparkline } from './Sparkline.tsx';

/**
 * The same position over the last 7 days, hour by hour: what funding actually paid, what the
 * spot/perp gap did to the hedge, and the fees. Uses the tested shared/backtest.ts.
 */
export function Replay(props: { assetKey: string; perp: PerpRow; mint?: string; sizeUsd: number; spotRoundTrip: number }) {
  const { assetKey, perp, mint, sizeUsd, spotRoundTrip } = props;
  const [data, setData] = useState<BacktestData & { key: string }>();
  const [err, setErr] = useState('');
  const key = `${assetKey}|${perp.exchangeId}|${perp.symbol}|${mint ?? ''}`;

  useEffect(() => {
    let alive = true;
    setErr('');
    api.backtestData(assetKey, perp.exchangeId, perp.symbol, mint)
      .then((d) => alive && setData({ ...d, key }))
      .catch((e) => alive && setErr(e.message));
    return () => { alive = false; };
  }, [key]);

  const fresh = data?.key === key ? data : undefined;
  const r = useMemo(() => fresh && backtest({
    sizeUsd, spot: fresh.spot, perp: fresh.perp, funding: fresh.funding,
    // without a Jupiter quote yet, assume 10 bp round trip and say so
    spotRoundTrip: Number.isFinite(spotRoundTrip) ? spotRoundTrip : 0.001, perpTaker: perp.takerFee,
  }), [fresh, sizeUsd, spotRoundTrip, perp.takerFee]);

  if (err) return <p className="muted small">Replay unavailable: {err}</p>;
  if (!fresh) return <div className="replay"><span className="skel" style={{ width: '100%', height: 72 }} /></div>;
  if (!fresh.perp.length) return <p className="muted small">No hourly perp prices available for this asset, so the last 7 days cannot be replayed.</p>;
  if (!r) return <p className="muted small">Not enough overlapping hours between the Solana pool and the perp to replay.</p>;

  const days = r.hours / 24;
  return (
    <div className="replay">
      <h4>The last {days.toFixed(1)} days, replayed</h4>
      <Sparkline points={r.steps.map((s) => ({ t: s.t, v: s.total }))} height={72} zero label="Running result of the position" format={(v) => usd(v, { signed: true })} />
      <dl className="waterfall">
        <dt>Funding actually settled ({r.settlements} payments{!fresh.funding.length ? ', no history for this venue' : ''})</dt>
        <dd className={r.fundingUsd < 0 ? 'neg' : 'pos'}>{usd(r.fundingUsd, { signed: true })}</dd>
        <dt>Hedge: spot gain minus perp gain (the gap moving)</dt>
        <dd className={r.hedgePnlUsd < 0 ? 'neg' : 'pos'}>{usd(r.hedgePnlUsd, { signed: true })}</dd>
        <dt>Swap costs and perp fees</dt>
        <dd className="neg">{usd(-r.costsUsd)}</dd>
        <dt className="total">Result over {days.toFixed(1)} days</dt>
        <dd className={`total ${r.totalUsd < 0 ? 'neg' : 'pos'}`}>{usd(r.totalUsd, { signed: true })}<span className="muted small"> ({pct(r.apr, 1)} APR)</span></dd>
      </dl>
      <p className="small">
        Worst dip from a high: <strong>{usd(-r.maxDrawdownUsd)}</strong>. The gap between the Solana price and the perp ranged from{' '}
        <strong>{signedPct(r.worstGap)}</strong> to <strong>{signedPct(r.bestGap)}</strong>
        {Math.abs(r.hedgePnlUsd) > Math.abs(r.fundingUsd) && <>: over a week, gap noise moved the result more than funding did</>}.
      </p>
      <p className="muted small">
        Spot: {fresh.spotSource}. Perp: {fresh.perpSource}. Funding: {fresh.fundingSource ?? 'none'}.
        Hourly closes; a fill at a different minute would differ.{!Number.isFinite(spotRoundTrip) && ' Swap cost assumed 0.10% until the Jupiter quote arrives.'}
      </p>
    </div>
  );
}
