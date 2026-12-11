// Small shared UI pieces: one icon family (1.75px stroke, round caps, 20px grid), theme toggle,
// skeleton rows, and the diverging funding bar.
import { useEffect, useState } from 'react';

const Svg = (p: { children: React.ReactNode; size?: number; label?: string }) => (
  <svg width={p.size ?? 16} height={p.size ?? 16} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.75}
    strokeLinecap="round" strokeLinejoin="round" aria-hidden={p.label ? undefined : true} role={p.label ? 'img' : undefined} aria-label={p.label}>
    {p.children}
  </svg>
);

export const Icon = {
  /** Two legs that offset each other: the desk's mark. */
  Logo: () => (
    <svg width={20} height={20} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden>
      <path d="M3 13.5 7.5 9l3 3L17 5.5" />
      <path d="M3 6.5 7.5 11l3-3L17 14.5" opacity={0.45} />
    </svg>
  ),
  Sun: () => <Svg><circle cx="10" cy="10" r="3.5" /><path d="M10 2v1.5M10 16.5V18M2 10h1.5M16.5 10H18M4.3 4.3l1.1 1.1M14.6 14.6l1.1 1.1M4.3 15.7l1.1-1.1M14.6 5.4l1.1-1.1" /></Svg>,
  Moon: () => <Svg><path d="M16.5 12.2A7 7 0 0 1 7.8 3.5a7 7 0 1 0 8.7 8.7Z" /></Svg>,
  Check: () => <Svg size={12}><path d="m4.5 10.5 3.5 3.5 7.5-8" /></Svg>,
  Alert: () => <Svg size={12}><path d="M10 6v5M10 14.2v.1" /><circle cx="10" cy="10" r="7.5" /></Svg>,
  Close: () => <Svg><path d="m5 5 10 10M15 5 5 15" /></Svg>,
  Download: () => <Svg size={14}><path d="M10 3v10M5.5 8.5 10 13l4.5-4.5M4 17h12" /></Svg>,
  Search: () => <Svg size={16}><circle cx="9" cy="9" r="5.5" /><path d="m13.2 13.2 3.8 3.8" /></Svg>,
  Chevron: () => <Svg size={14}><path d="m8 5 5 5-5 5" /></Svg>,
};

type Theme = 'light' | 'dark' | 'system';
const stored = (): Theme => (localStorage.getItem('theme') as Theme) || 'dark';
const effective = (t: Theme) => (t === 'system' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : t);

/** Flips between light and dark; the first visit follows the OS. */
export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>(stored);
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'system') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', theme);
    localStorage.setItem('theme', theme);
  }, [theme]);
  const dark = effective(theme) === 'dark';
  return (
    <button className="icon-btn" onClick={() => setTheme(dark ? 'light' : 'dark')} aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'} title={dark ? 'Light theme' : 'Dark theme'}>
      {dark ? <Icon.Sun /> : <Icon.Moon />}
    </button>
  );
}

/** Table-shaped placeholder that holds the layout while data loads. */
export function SkeletonRows(props: { rows?: number; cols: number }) {
  return (
    <div className="tablewrap" aria-busy="true" aria-label="Loading">
      <table className="grid">
        <tbody>
          {Array.from({ length: props.rows ?? 8 }, (_, i) => (
            <tr key={i} className="skel-row">
              {Array.from({ length: props.cols }, (_, j) => (
                <td key={j} className={j ? 'r' : ''}><span className="skel" style={{ width: j ? `${40 + ((i * 7 + j * 13) % 40)}%` : '60%' }} /></td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Diverging bar for a funding APR: blue to the right when shorts are paid, red to the left when they pay.
 * Scale is capped at +/- `cap`; the value itself is always printed beside it, so color is never the only cue.
 */
export function FundingBar(props: { apr: number; cap?: number }) {
  const cap = props.cap ?? 0.4;
  if (!Number.isFinite(props.apr)) return null;
  const w = Math.min(1, Math.abs(props.apr) / cap) * 50;
  const pos = props.apr >= 0;
  return (
    <span className="fbar" aria-hidden>
      <span className={`fbar-fill ${pos ? 'p' : 'n'}`} style={pos ? { left: '50%', width: `${w}%` } : { right: '50%', width: `${w}%` }} />
    </span>
  );
}

/** One shared clock so every schedule strip on screen ticks together, twice a minute. */
let clockNow = Date.now();
const clockSubs = new Set<(t: number) => void>();
setInterval(() => { clockNow = Date.now(); clockSubs.forEach((f) => f(clockNow)); }, 30_000);
export function useNow() {
  const [t, setT] = useState(clockNow);
  useEffect(() => { clockSubs.add(setT); return () => { clockSubs.delete(setT); }; }, []);
  return t;
}

/** Next funding payment, assuming the venue settles on UTC-aligned interval boundaries (00:00, 08:00, 16:00 for 8h). */
export const nextPayment = (intervalHours: number, now: number) => {
  const p = intervalHours * 3_600_000;
  return Math.ceil((now + 1) / p) * p;
};
const until = (ms: number) => {
  const m = Math.max(0, Math.round(ms / 60_000));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
};

/**
 * The desk's timetable strip: one tick for every funding payment in the next 24 hours, with "now" at the left edge.
 * An hourly venue draws 24 ticks, an 8-hour venue draws 3, so the interval is visible before it is read.
 */
export function Schedule(props: { hours?: number; compact?: boolean }) {
  const now = useNow();
  const h = props.hours;
  if (!h || !Number.isFinite(h) || h <= 0) return <span className="muted small">interval unknown</span>;
  const first = nextPayment(h, now);
  const ticks: number[] = [];
  for (let t = first; t <= now + 86_400_000 && ticks.length < 48; t += h * 3_600_000) ticks.push((t - now) / 86_400_000);
  const label = `every ${h}h`;
  return (
    <span className={`sched${props.compact ? ' compact' : ''}`} title={`Pays ${label}. Next payment at ${new Date(first).toISOString().slice(11, 16)} UTC, assuming UTC-aligned settlements.`}>
      <span className="sched-track" aria-hidden>
        <span className="sched-now" />
        {ticks.map((x, i) => <span key={i} className={`sched-tick${i === 0 ? ' next' : ''}`} style={{ left: `${x * 100}%` }} />)}
      </span>
      <span className="sched-label"><span className="sched-every">{label}</span><span className="sched-next">next in {until(first - now)}</span></span>
    </span>
  );
}

/** Download button for a table: builds the CSV when clicked, so it reflects the current filters. */
export function CsvButton(props: { name: string; build: () => string }) {
  function save() {
    const blob = new Blob([props.build()], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${props.name}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '')}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  return <button className="ghost csv" onClick={save} title="Download this table as CSV"><Icon.Download /> CSV</button>;
}
