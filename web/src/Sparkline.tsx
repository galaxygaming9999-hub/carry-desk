import { useRef, useState } from 'react';

interface Pt { t: number; v: number }

const fmtTime = (t: number) =>
  new Date(t).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const fmtDay = (t: number) => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

/**
 * Single-series line chart (dataviz mark spec: 2px line in the accent, light area, hairline zero
 * baseline, no legend since the title names the series). Hover or arrow keys move a crosshair
 * with a tooltip; the first and last dates label the x-axis.
 */
export function Sparkline(props: {
  points: Pt[];
  height?: number;
  zero?: boolean;
  label?: string;
  format?: (v: number) => string;
}) {
  const { points, height = 48, zero, label = 'trend', format = (v) => v.toPrecision(4) } = props;
  const [hover, setHover] = useState<number>();
  const box = useRef<HTMLDivElement>(null);
  if (points.length < 2) return null;

  const w = 320;
  const h = height;
  const ts = points.map((p) => p.t);
  const vs = points.map((p) => p.v);
  const t0 = Math.min(...ts), t1 = Math.max(...ts);
  let v0 = Math.min(...vs), v1 = Math.max(...vs);
  if (zero) { v0 = Math.min(v0, 0); v1 = Math.max(v1, 0); }
  if (v1 === v0) { v1 += 1e-9; v0 -= 1e-9; }
  const x = (t: number) => ((t - t0) / (t1 - t0 || 1)) * w;
  const y = (v: number) => h - 3 - ((v - v0) / (v1 - v0)) * (h - 6);
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join('');
  const base = zero && v0 < 0 && v1 > 0 ? y(0) : h;
  const area = `${d}L${x(points[points.length - 1].t).toFixed(1)},${base}L${x(points[0].t).toFixed(1)},${base}Z`;

  const nearest = (clientX: number) => {
    const r = box.current?.getBoundingClientRect();
    if (!r) return;
    const t = t0 + ((clientX - r.left) / r.width) * (t1 - t0);
    let best = 0;
    for (let i = 1; i < points.length; i++) if (Math.abs(points[i].t - t) < Math.abs(points[best].t - t)) best = i;
    setHover(best);
  };
  const hp = hover !== undefined ? points[hover] : undefined;
  const pctX = hp ? (x(hp.t) / w) * 100 : 0;
  const pxY = hp ? y(hp.v) : 0;

  return (
    <div>
      <div
        ref={box}
        className="spark-wrap"
        tabIndex={0}
        role="img"
        aria-label={`${label}: ${points.length} points from ${fmtDay(t0)} to ${fmtDay(t1)}, last ${format(vs[vs.length - 1])}`}
        onPointerMove={(e) => nearest(e.clientX)}
        onPointerLeave={() => setHover(undefined)}
        onBlur={() => setHover(undefined)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight') setHover((i) => Math.min(points.length - 1, (i ?? -1) + 1));
          if (e.key === 'ArrowLeft') setHover((i) => Math.max(0, (i ?? points.length) - 1));
        }}
        style={{ height: h, cursor: 'crosshair' }}
      >
        <svg className="spark" viewBox={`0 0 ${w} ${h}`} width="100%" height={h} preserveAspectRatio="none" aria-hidden>
          {zero && v0 < 0 && v1 > 0 && <line x1={0} x2={w} y1={y(0)} y2={y(0)} className="zero" />}
          <path d={area} className="area" />
          <path d={d} className="line" />
          {hp && <line x1={x(hp.t)} x2={x(hp.t)} y1={0} y2={h} className="cross" />}
        </svg>
        {hp && (
          <>
            <span className="spark-dot" style={{ left: `${pctX}%`, top: pxY }} />
            <span className="tip" style={{ left: `clamp(60px, ${pctX}%, calc(100% - 60px))`, top: pxY }}>
              <b>{format(hp.v)}</b> · {fmtTime(hp.t)}
            </span>
          </>
        )}
      </div>
      <div className="spark-axis"><span>{fmtDay(t0)}</span><span>{fmtDay(t1)}</span></div>
    </div>
  );
}
