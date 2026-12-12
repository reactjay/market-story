// Browser client for the /api/cg proxy. Requests are de-duplicated, run with bounded concurrency,
// and recorded per story so the methodology can list exactly which endpoints were called.
import type { Ctx, SourceCall } from '../stories/types';

const memo = new Map<string, Promise<any>>();
const MAX = 8;
let active = 0;
const queue: (() => void)[] = [];

async function slot() {
  if (active >= MAX) await new Promise<void>((r) => queue.push(r));
  active++;
}
function release() {
  active--;
  queue.shift()?.();
}

async function getJson(url: string, tries = 3): Promise<any> {
  for (let i = 0; i < tries; i++) {
    await slot();
    try {
      const res = await fetch(url);
      if (res.status === 429 || res.status >= 500) throw Object.assign(new Error(`HTTP ${res.status}`), { retry: true });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || json?.status?.error_message || `HTTP ${res.status}`);
      return json;
    } catch (e: any) {
      if (!e.retry || i === tries - 1) throw e;
      await new Promise((r) => setTimeout(r, 800 * (i + 1)));
    } finally {
      release();
    }
  }
}

/** Normalizes a concrete path into an endpoint pattern for the sources list. */
export function endpointOf(path: string): string {
  return path
    .replace(/\/coins\/(?!markets|categories)[a-z0-9-]+\/market_chart/, '/coins/{id}/market_chart')
    .replace(/\/coins\/(?!markets|categories)[a-z0-9-]+$/, '/coins/{id}')
    .replace(/\/tokens\/multi\/[^/?]+/, '/tokens/multi/{addresses}')
    .replace(/\/tokens\/[1-9A-HJ-NP-Za-km-z]{32,44}\/info/, '/tokens/{address}/info')
    .replace(/\/pools\/[1-9A-HJ-NP-Za-km-z]{32,44}/, '/pools/{address}');
}

export function makeCtx(log: (m: string) => void): Ctx & { sources: () => SourceCall[] } {
  const ledger = new Map<string, number>();
  const cg = <T,>(path: string, params: Record<string, string | number | undefined> = {}): Promise<T> => {
    const qs = new URLSearchParams({ p: path });
    for (const [k, v] of Object.entries(params)) if (v !== undefined) qs.set(k, String(v));
    const url = `/api/cg?${qs}`;
    const ep = endpointOf(path);
    ledger.set(ep, (ledger.get(ep) ?? 0) + 1);
    if (!memo.has(url)) {
      const pr = getJson(url);
      memo.set(url, pr);
      pr.catch(() => memo.delete(url));
      setTimeout(() => memo.delete(url), 10 * 60 * 1000);
    }
    return memo.get(url)!;
  };
  const api = <T,>(path: string): Promise<T> => getJson(path);
  return {
    log,
    cg,
    api,
    sources: () => [...ledger.entries()].map(([endpoint, calls]) => ({ endpoint, calls })).sort((a, b) => b.calls - a.calls),
  };
}

/** Runs async work over items with a limit, reporting progress. */
export async function pool<T, R>(items: T[], fn: (t: T, i: number) => Promise<R>, onProgress?: (done: number) => void): Promise<R[]> {
  let done = 0;
  return Promise.all(
    items.map((t, i) =>
      fn(t, i).then((r) => {
        onProgress?.(++done);
        return r;
      }),
    ),
  );
}
