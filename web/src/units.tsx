import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

/**
 * How funding is quoted. Venues quote per interval, dashboards quote APR; traders switch between them.
 * "8h" and "bps" normalise every venue to an 8-hour period so hourly and 8-hourly venues compare directly.
 */
export type Unit = 'apr' | '8h' | 'bps';
export const UNITS: { id: Unit; label: string; title: string }[] = [
  { id: 'apr', label: 'APR', title: 'Annualised, simple: rate per interval × payments per year' },
  { id: '8h', label: '8h %', title: 'Funding per 8 hours, so hourly and 8-hourly venues compare directly' },
  { id: 'bps', label: '8h bp', title: 'Funding per 8 hours in basis points (1 bp = 0.01%)' },
];

const per8h = (apr: number) => (apr * 8) / 8760;

export function fmtFunding(apr: number, unit: Unit, dp?: number): string {
  if (!Number.isFinite(apr)) return '–';
  if (unit === 'apr') return `${(apr * 100).toFixed(dp ?? 1)}%`;
  if (unit === '8h') return `${(per8h(apr) * 100).toFixed(dp ?? 4)}%`;
  return `${(per8h(apr) * 10_000).toFixed(dp ?? 2)} bp`;
}

const Ctx = createContext<{ unit: Unit; setUnit: (u: Unit) => void }>({ unit: 'apr', setUnit: () => {} });

export function UnitProvider(props: { children: ReactNode }) {
  const [unit, setUnit] = useState<Unit>(() => {
    const u = typeof localStorage !== 'undefined' ? localStorage.getItem('unit') : null;
    return u === '8h' || u === 'bps' ? u : 'apr';
  });
  useEffect(() => { try { localStorage.setItem('unit', unit); } catch { /* private mode */ } }, [unit]);
  return <Ctx.Provider value={{ unit, setUnit }}>{props.children}</Ctx.Provider>;
}

export const useUnit = () => useContext(Ctx);

export function UnitToggle() {
  const { unit, setUnit } = useUnit();
  return (
    <div className="seg" role="radiogroup" aria-label="Quote funding as">
      {UNITS.map((u) => (
        <button key={u.id} role="radio" aria-checked={unit === u.id} className={unit === u.id ? 'on' : ''} title={u.title} onClick={() => setUnit(u.id)}>
          {u.label}
        </button>
      ))}
    </div>
  );
}
