export const num = (v: unknown): number => {
  const n = typeof v === 'string' ? parseFloat(v) : typeof v === 'number' ? v : NaN;
  return Number.isFinite(n) ? n : NaN;
};

export function quantile(values: number[], q: number): number {
  const xs = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!xs.length) return NaN;
  const pos = (xs.length - 1) * q;
  const lo = Math.floor(pos), hi = Math.ceil(pos);
  return xs[lo] + (xs[hi] - xs[lo]) * (pos - lo);
}
export const median = (v: number[]) => quantile(v, 0.5);
export const sum = (v: number[]) => v.reduce((a, b) => a + (Number.isFinite(b) ? b : 0), 0);
export const mean = (v: number[]) => {
  const xs = v.filter(Number.isFinite);
  return xs.length ? sum(xs) / xs.length : NaN;
};
export const share = (part: number, whole: number) => (whole > 0 ? (part / whole) * 100 : NaN);
export const change = (from: number, to: number) => (from > 0 ? (to / from - 1) * 100 : NaN);

/** Largest peak-to-trough fall in a series of [t, v] points. */
export function maxDrawdown(points: [number, number][]) {
  let peak = points[0], best = { peak: points[0], trough: points[0], dd: 0 };
  for (const p of points) {
    if (p[1] > peak[1]) peak = p;
    const dd = (p[1] / peak[1] - 1) * 100;
    if (dd < best.dd) best = { peak, trough: p, dd };
  }
  return best;
}

/** Value of a [t, v] series at (or just before) time t. */
export function valueAt(points: [number, number][], t: number): number {
  let v = NaN;
  for (const p of points) {
    if (p[0] > t) break;
    v = p[1];
  }
  return Number.isFinite(v) ? v : points[0]?.[1] ?? NaN;
}

/** Collapses market_chart points to one per UTC day (last value of each day). */
export function daily(points: [number, number][]): [number, number][] {
  const byDay = new Map<number, number>();
  for (const [t, v] of points) byDay.set(Math.floor(t / 86400000) * 86400000, v);
  return [...byDay.entries()].sort((a, b) => a[0] - b[0]);
}

/**
 * Replaces isolated one-day glitches (a value 2.5x above or below the median of the
 * surrounding week) with that median. CoinGecko market-cap history occasionally has
 * single-day supply errors; left in, they create peaks that never happened.
 */
export function despike(s: [number, number][], w = 3, k = 2.5): [number, number][] {
  return s.map(([t, v], i) => {
    const win = s.slice(Math.max(0, i - w), i).concat(s.slice(i + 1, i + 1 + w)).map((p) => p[1]).filter((x) => x > 0);
    if (win.length < 2 || !(v > 0)) return [t, v];
    const m = median(win);
    return v > m * k || v < m / k ? [t, m] : [t, v];
  });
}

/** Sums several daily series on their shared days, after removing one-day glitches. */
export function sumSeries(list: [number, number][][]): [number, number][] {
  if (!list.length) return [];
  const maps = list.map((s) => new Map(despike(daily(s))));
  const days = [...maps[0].keys()].filter((d) => maps.every((m) => m.has(d))).sort((a, b) => a - b);
  return days.map((d) => [d, sum(maps.map((m) => m.get(d)!))]);
}

export const rebase = (s: [number, number][], base = 100): [number, number][] => (s.length ? s.map(([t, v]) => [t, (v / s[0][1]) * base]) : []);

export function logBins(values: number[], edges: number[], fmt: (v: number) => string) {
  return edges.slice(0, -1).map((lo, i) => {
    const hi = edges[i + 1];
    return { label: i === edges.length - 2 ? `${fmt(lo)}+` : `${fmt(lo)}–${fmt(hi)}`, count: values.filter((v) => v >= lo && (i === edges.length - 2 ? true : v < hi)).length };
  });
}

export const STABLE_OR_WRAPPED = /(^|-)(usd|usdc|usdt|usds|dai|pyusd|eur|wrapped|bridged|wormhole|portal|binance-peg|staked|msol|jitosol|bsol|jupsol|inf|hsol|dsol|vsol|bnsol)(-|$)|usd|tether|usd-coin|global-dollar|ethena|ondo-us-dollar|hashnote|first-digital|paypal|frax|liquity|coinbase-wrapped|wrapped-|-wormhole|sanctum/;
