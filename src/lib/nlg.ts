// Small, deterministic sentence helpers. They never add facts; they only phrase numbers they are given.
export function usd(v: number, digits = 2): string {
  if (!Number.isFinite(v)) return 'n/a';
  const a = Math.abs(v);
  const s = a >= 1e9 ? `$${(a / 1e9).toFixed(digits)}B` : a >= 1e6 ? `$${(a / 1e6).toFixed(digits)}M` : a >= 1e3 ? `$${(a / 1e3).toFixed(a >= 1e5 ? 0 : 1)}K` : a >= 1 ? `$${a.toFixed(2)}` : `$${a.toPrecision(3)}`;
  return v < 0 ? `−${s}` : s;
}
export function pct(v: number, signed = false, digits?: number): string {
  if (!Number.isFinite(v)) return 'n/a';
  if (v === 0) return '0%';
  if (digits === undefined && Math.abs(v) < 0.05) return `${signed ? (v > 0 ? '+' : '−') : v < 0 ? '−' : ''}<0.1%`;
  const d = digits ?? (Math.abs(v) >= 100 ? 0 : Math.abs(v) >= 10 ? 1 : 1);
  const s = `${Math.abs(v).toFixed(d)}%`;
  if (!signed) return v < 0 ? `−${s}` : s;
  return v > 0 ? `+${s}` : v < 0 ? `−${s}` : s;
}
export const int = (v: number) => (Number.isFinite(v) ? Math.round(v).toLocaleString('en-US') : 'n/a');
export const b = (s: string | number) => `**${s}**`;

export function moved(v: number): string {
  if (!Number.isFinite(v)) return 'was unchanged';
  if (Math.abs(v) < 0.5) return 'was roughly flat';
  return v > 0 ? `rose ${b(pct(v))}` : `fell ${b(pct(-v))}`;
}

/** "about one in five" style phrasing for a share in percent. */
export function oneIn(sharePct: number): string {
  if (!Number.isFinite(sharePct) || sharePct <= 0) return 'none';
  if (sharePct < 1) return 'fewer than one in a hundred';
  if (sharePct >= 95) return 'almost all';
  if (sharePct >= 70) return `about ${Math.round(sharePct / 10)} in 10`;
  if (sharePct >= 45 && sharePct <= 55) return 'about half';
  const n = Math.round(100 / sharePct);
  if (n <= 1) return 'most';
  if (n > 1000) return 'fewer than one in a thousand';
  const words: Record<number, string> = { 2: 'two', 3: 'three', 4: 'four', 5: 'five', 6: 'six', 7: 'seven', 8: 'eight', 9: 'nine', 10: 'ten' };
  return `roughly one in ${words[n] ?? n.toLocaleString('en-US')}`;
}

export function list(items: string[], max = 3): string {
  const xs = items.slice(0, max);
  if (xs.length <= 1) return xs.join('');
  return `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;
}

export const date = (t: number) => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
export const month = (t: number) => new Date(t).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
export const plural = (n: number, one: string, many = one + 's') => `${int(n)} ${n === 1 ? one : many}`;
