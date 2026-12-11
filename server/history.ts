import { readFileSync, writeFileSync, mkdirSync, renameSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type { Snapshot } from '../shared/types.ts';
import type { snapshot as Snap } from './markets.ts';

// CoinGecko gives current funding, not funding history. We record a snapshot every 10 minutes
// so the UI can show how stable funding has been since this server started collecting.

const FILE = resolve(process.env.HISTORY_FILE ?? 'data/history.json');
const KEEP_MS = 14 * 24 * 3_600_000;

let store: Record<string, Snapshot[]> = {};
try { store = JSON.parse(readFileSync(FILE, 'utf8')); } catch { store = {}; }

export function historyFor(key: string): Snapshot[] {
  return store[key] ?? [];
}

export function record(s: Awaited<ReturnType<typeof Snap>>) {
  const t = s.at;
  for (const row of s.rows) {
    const venues: Record<string, number> = {};
    for (const p of s.perps.get(row.key) ?? []) if (p.rankable) venues[`${p.exchangeId}:${p.symbol}`] = p.apr;
    const list = (store[row.key] ??= []);
    if (list.length && t - list[list.length - 1].t < 5 * 60_000) continue;
    list.push({ t, oiWeightedApr: row.oiWeightedApr, premium: row.spot[0]?.premium, venues });
    while (list.length && t - list[0].t > KEEP_MS) list.shift();
  }
  try {
    mkdirSync(dirname(FILE), { recursive: true });
    writeFileSync(FILE + '.tmp', JSON.stringify(store));
    renameSync(FILE + '.tmp', FILE);
  } catch (e) {
    console.warn('history write failed', e);
  }
}
