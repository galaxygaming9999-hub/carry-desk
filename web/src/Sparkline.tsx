/** Minimal SVG line chart. `zero` draws the zero line when the range crosses it. */
export function Sparkline(props: { points: { t: number; v: number }[]; height?: number; zero?: boolean }) {
  const { points, height = 48, zero } = props;
  const w = 320;
  const h = height;
  if (points.length < 2) return null;
  const ts = points.map((p) => p.t);
  const vs = points.map((p) => p.v);
  const t0 = Math.min(...ts), t1 = Math.max(...ts);
  let v0 = Math.min(...vs), v1 = Math.max(...vs);
  if (zero) { v0 = Math.min(v0, 0); v1 = Math.max(v1, 0); }
  if (v1 === v0) { v1 += 1e-9; v0 -= 1e-9; }
  const x = (t: number) => ((t - t0) / (t1 - t0 || 1)) * (w - 2) + 1;
  const y = (v: number) => h - 2 - ((v - v0) / (v1 - v0)) * (h - 4);
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join('');
  const up = vs[vs.length - 1] >= vs[0];
  return (
    <svg className="spark" viewBox={`0 0 ${w} ${h}`} width="100%" height={h} preserveAspectRatio="none" role="img" aria-label="trend">
      {zero && v0 < 0 && v1 > 0 && <line x1={0} x2={w} y1={y(0)} y2={y(0)} className="zero" />}
      <path d={d} className={up ? 'line up' : 'line down'} />
    </svg>
  );
}
