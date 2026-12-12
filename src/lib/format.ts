export function fmtUsd(v: number, compact = false): string {
  if (!isFinite(v)) return '—';
  if (compact && Math.abs(v) >= 1e4) return '$' + Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 }).format(v);
  return v.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: Math.abs(v) < 1 ? 4 : 2 });
}

export function fmtPrice(v: number): string {
  if (!isFinite(v)) return '—';
  if (v >= 1) return '$' + v.toLocaleString('en-US', { maximumFractionDigits: v >= 1000 ? 0 : 2, minimumFractionDigits: v >= 1000 ? 0 : 2 });
  return '$' + v.toPrecision(4);
}

export function pricePrecision(v: number): number {
  if (!(v > 0)) return 2;
  if (v >= 1) return 2;
  return Math.min(12, Math.ceil(-Math.log10(v)) + 3);
}

export function fmtPct(v: number, signed = true): string {
  if (!isFinite(v)) return '—';
  return (signed && v > 0 ? '+' : '') + v.toFixed(Math.abs(v) < 10 ? 2 : 1) + '%';
}

export function fmtSigned(v: number): string {
  if (!isFinite(v)) return '—';
  return (v > 0 ? '+' : v < 0 ? '−' : '') + fmtUsd(Math.abs(v), true);
}

export function fmtQty(v: number): string {
  if (v >= 1000) return Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 }).format(v);
  return v.toLocaleString('en-US', { maximumSignificantDigits: 5 });
}

export function fmtDate(t: number, withTime: boolean): string {
  const d = new Date(t * 1000);
  return withTime
    ? d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }) + ' UTC'
    : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}
