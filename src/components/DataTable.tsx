import { useMemo, useState } from 'react';
import type { Story } from '../stories/types';
import { usd } from '../lib/nlg';

function cell(v: unknown, f?: string): string {
  if (v === null || v === undefined || (typeof v === 'number' && !Number.isFinite(v))) return '—';
  if (typeof v !== 'number') return String(v);
  switch (f) {
    case 'usd': return usd(v);
    case 'pct': return `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(Math.abs(v) >= 100 ? 0 : 1)}%`;
    case 'date': return new Date(v).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
    case 'num': return v >= 1000 ? Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 }).format(v) : v.toLocaleString('en-US', { maximumSignificantDigits: 5 });
    default: return String(v);
  }
}

export function toCsv(t: Story['table']): string {
  const esc = (s: unknown) => {
    const v = s === null || s === undefined || (typeof s === 'number' && !Number.isFinite(s)) ? '' : String(s);
    return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
  };
  const head = t.columns.map((c) => esc(c.label)).join(',');
  const rows = t.rows.map((r) => t.columns.map((c) => esc(c.fmt === 'date' && typeof r[c.key] === 'number' ? new Date(r[c.key] as number).toISOString() : r[c.key])).join(','));
  return [head, ...rows].join('\n');
}

export function DataTable({ table, onCsv }: { table: Story['table']; onCsv: () => void }) {
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(null);
  const [all, setAll] = useState(false);
  const rows = useMemo(() => {
    if (!sort) return table.rows;
    return [...table.rows].sort((a, z) => {
      const x = a[sort.key], y = z[sort.key];
      if (typeof x === 'number' && typeof y === 'number') return (x - y) * sort.dir;
      return String(x ?? '').localeCompare(String(y ?? '')) * sort.dir;
    });
  }, [table, sort]);
  const shown = all ? rows : rows.slice(0, 25);
  return (
    <div className="dtable">
      <div className="dt-head">
        <h4>{table.title}</h4>
        <span className="dt-n">{table.rows.length.toLocaleString('en-US')} rows</span>
        <button className="btn ghost sm" onClick={onCsv}>Download CSV</button>
      </div>
      <div className="dt-scroll">
        <table>
          <thead>
            <tr>
              {table.columns.map((c) => (
                <th key={c.key} className={c.align === 'right' ? 'r' : ''} onClick={() => setSort((s) => ({ key: c.key, dir: s?.key === c.key ? (s.dir === 1 ? -1 : 1) : -1 }))}>
                  {c.label}
                  {sort?.key === c.key && <span className="sort">{sort.dir === 1 ? '↑' : '↓'}</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((r, i) => (
              <tr key={i}>
                {table.columns.map((c) => (
                  <td key={c.key} className={`${c.align === 'right' ? 'r' : ''}${c.key === 'mint' || c.key === 'address' ? ' mono-s' : ''}`}>
                    {(c.key === 'mint' || c.key === 'address') && typeof r[c.key] === 'string' && r[c.key] ? (
                      <a href={`https://solscan.io/token/${r[c.key]}`} target="_blank" rel="noreferrer">{String(r[c.key]).slice(0, 4)}…{String(r[c.key]).slice(-4)}</a>
                    ) : (
                      cell(r[c.key], c.fmt)
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > 25 && (
        <button className="btn ghost sm dt-more" onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : `Show all ${rows.length.toLocaleString('en-US')} rows`}
        </button>
      )}
    </div>
  );
}
