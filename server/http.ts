// Small fetch layer: per-host pacing, caching with in-flight dedupe, stale-on-error, and a call log
// that the UI shows so every number can be traced to the request that produced it.

export interface CallLogEntry {
  at: number;
  source: string;
  path: string;
  status: number | 'error';
  ms: number;
  cached?: boolean;
}

const LOG_MAX = 200;
export const callLog: CallLogEntry[] = [];
function log(e: CallLogEntry) {
  callLog.unshift(e);
  if (callLog.length > LOG_MAX) callLog.length = LOG_MAX;
}

class Pacer {
  private next = 0;
  constructor(private spacingMs: number) {}
  async wait() {
    const now = Date.now();
    const at = Math.max(now, this.next);
    this.next = at + this.spacingMs;
    if (at > now) await new Promise((r) => setTimeout(r, at - now));
  }
}

const pacers = new Map<string, Pacer>();
export function setPacing(source: string, spacingMs: number) {
  pacers.set(source, new Pacer(spacingMs));
}

interface CacheEntry { exp: number; value?: unknown; promise?: Promise<unknown> }
const cache = new Map<string, CacheEntry>();

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export interface FetchOpts {
  source: string;        // label for pacing and the call log, e.g. "coingecko"
  url: string;
  logPath?: string;      // what to show in the call log (no keys)
  headers?: Record<string, string>;
  method?: 'GET' | 'POST';
  body?: unknown;
  ttlMs: number;
  /** Never cache and never fall back to an old value (transactions, statuses). */
  fresh?: boolean;
}

async function doFetch<T>(o: FetchOpts): Promise<T> {
  const pacer = pacers.get(o.source);
  for (let attempt = 0; ; attempt++) {
    await pacer?.wait();
    const t0 = Date.now();
    let res: Response;
    try {
      res = await fetch(o.url, {
        method: o.method ?? 'GET',
        headers: { accept: 'application/json', ...(o.body ? { 'content-type': 'application/json' } : {}), ...o.headers },
        body: o.body ? JSON.stringify(o.body) : undefined,
        signal: AbortSignal.timeout(30_000),
      });
    } catch (e) {
      log({ at: t0, source: o.source, path: o.logPath ?? o.url, status: 'error', ms: Date.now() - t0 });
      if (attempt < 2) continue;
      throw e;
    }
    log({ at: t0, source: o.source, path: o.logPath ?? o.url, status: res.status, ms: Date.now() - t0 });
    if (res.status === 429 && attempt < 3) {
      const retryAfter = Number(res.headers.get('retry-after')) || 15 * (attempt + 1);
      await new Promise((r) => setTimeout(r, retryAfter * 1000));
      continue;
    }
    if (!res.ok) throw new HttpError(res.status, `${o.source} ${res.status} ${o.logPath ?? ''}`);
    return (await res.json()) as T;
  }
}

/** Cached fetch. On error, serves the last good value if there is one. */
export async function cachedJson<T>(o: FetchOpts): Promise<T> {
  if (o.fresh) return doFetch<T>(o);
  const key = `${o.method ?? 'GET'} ${o.url} ${o.body ? JSON.stringify(o.body) : ''}`;
  const hit = cache.get(key);
  const now = Date.now();
  if (hit?.value !== undefined && hit.exp > now) return hit.value as T;
  if (hit?.promise) return hit.promise as Promise<T>;
  const p = doFetch<T>(o)
    .then((v) => {
      cache.set(key, { exp: Date.now() + o.ttlMs, value: v });
      return v;
    })
    .catch((e) => {
      if (hit?.value !== undefined) {
        cache.set(key, { exp: Date.now() + 30_000, value: hit.value });
        return hit.value as T;
      }
      cache.delete(key);
      throw e;
    });
  cache.set(key, { exp: hit?.exp ?? 0, value: hit?.value, promise: p });
  return p;
}
