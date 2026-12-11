// When the underlying market is open. Tokenized stocks and stock perps trade 24/7, but the
// stock they track does not: while the exchange is closed, index prices go stale and the
// tokenized price can drift, then gap when the market reopens.

export type Session = 'open' | 'pre' | 'post' | 'closed' | 'always';

export interface MarketStatus {
  session: Session;
  label: string;
  /** Next regular open as epoch ms (undefined for crypto). */
  nextOpen?: number;
  /** Hours since the last regular close (only when not open). */
  hoursSinceClose?: number;
}

// NYSE full-day holidays and 1pm early closes, 2026-2027 (from NYSE's published calendar).
const HOLIDAYS = new Set([
  '2026-01-01', '2026-01-19', '2026-02-16', '2026-04-03', '2026-05-25', '2026-06-19', '2026-07-03',
  '2026-09-07', '2026-11-26', '2026-12-25',
  '2027-01-01', '2027-01-18', '2027-02-15', '2027-03-26', '2027-05-31', '2027-06-18', '2027-07-05',
  '2027-09-06', '2027-11-25', '2027-12-24',
]);
const EARLY_CLOSE = new Set(['2026-11-27', '2026-12-24', '2027-11-26']);

const nyFmt = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short',
});

function nyParts(t: number) {
  const p = Object.fromEntries(nyFmt.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute), weekday: p.weekday as string };
}

function isTradingDay(date: string, weekday: string) {
  return weekday !== 'Sat' && weekday !== 'Sun' && !HOLIDAYS.has(date);
}

const OPEN = 9 * 60 + 30;
const PRE = 4 * 60;
const POST_END = 20 * 60;
const closeMin = (date: string) => (EARLY_CLOSE.has(date) ? 13 * 60 : 16 * 60);

/** Scan forward/backward in 15-minute steps; cheap and DST-safe. */
function scan(t: number, dir: 1 | -1, want: (t: number) => boolean, maxHours = 24 * 6): number | undefined {
  const step = 15 * 60_000 * dir;
  let x = t - (t % (15 * 60_000));
  for (let i = 0; i < (maxHours * 4); i++) {
    x += step;
    if (want(x)) return x;
  }
  return undefined;
}

function regularOpen(t: number) {
  const { date, minutes, weekday } = nyParts(t);
  return isTradingDay(date, weekday) && minutes >= OPEN && minutes < closeMin(date);
}

export function usEquityStatus(now = Date.now()): MarketStatus {
  const { date, minutes, weekday } = nyParts(now);
  const trading = isTradingDay(date, weekday);
  if (trading && minutes >= OPEN && minutes < closeMin(date)) return { session: 'open', label: 'US market open' };
  const nextOpen = scan(now, 1, regularOpen);
  const lastOpenSlot = scan(now, -1, regularOpen);
  const hoursSinceClose = lastOpenSlot ? (now - (lastOpenSlot + 15 * 60_000)) / 3_600_000 : undefined;
  if (trading && minutes >= PRE && minutes < OPEN) return { session: 'pre', label: 'US pre-market', nextOpen, hoursSinceClose };
  if (trading && minutes >= closeMin(date) && minutes < POST_END) return { session: 'post', label: 'US after-hours', nextOpen, hoursSinceClose };
  const why = !trading && weekday !== 'Sat' && weekday !== 'Sun' ? 'holiday' : weekday === 'Sat' || weekday === 'Sun' ? 'weekend' : 'overnight';
  return { session: 'closed', label: `US market closed (${why})`, nextOpen, hoursSinceClose };
}

/** Gold and other commodities: treat as CME-style, Sunday 6pm to Friday 5pm ET with a daily 5-6pm break. */
export function commodityStatus(now = Date.now()): MarketStatus {
  const { minutes, weekday } = nyParts(now);
  const inBreak = minutes >= 17 * 60 && minutes < 18 * 60;
  const closed = weekday === 'Sat' || (weekday === 'Sun' && minutes < 18 * 60) || (weekday === 'Fri' && minutes >= 17 * 60) || inBreak;
  return closed ? { session: 'closed', label: 'Futures market closed' } : { session: 'open', label: 'Futures market open' };
}

export function statusFor(kind: 'crypto' | 'stock' | 'etf' | 'commodity' | string, now = Date.now()): MarketStatus {
  if (kind === 'crypto') return { session: 'always', label: 'Trades 24/7' };
  if (kind === 'commodity') return commodityStatus(now);
  return usEquityStatus(now);
}
