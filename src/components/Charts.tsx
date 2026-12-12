import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { scaleLinear, scaleLog, scaleTime } from 'd3-scale';
import { line as d3line, curveMonotoneX, curveLinear } from 'd3-shape';
import { motion } from 'motion/react';
import type { Figure, Unit, BarRow, Series, Point, Axis } from '../stories/types';
import { usd } from '../lib/nlg';

export function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(640);
  useLayoutEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(260, Math.floor(e.contentRect.width))));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

export function fmt(v: number, unit: Unit | 'date', signed = false): string {
  if (!Number.isFinite(v)) return '—';
  if (v === 0 && unit !== 'date') return unit === 'pct' ? '0%' : unit === 'usd' ? '$0' : '0';
  const sign = signed && v > 0 ? '+' : v < 0 ? '−' : '';
  const a = Math.abs(v);
  switch (unit) {
    case 'pct': return `${sign}${a >= 100 ? a.toFixed(0) : a >= 10 ? a.toFixed(1) : a.toFixed(a < 1 ? 2 : 1)}%`;
    case 'usd': return `${sign}${usd(a).replace('−', '')}`;
    case 'count': return `${sign}${Math.round(a).toLocaleString('en-US')}`;
    case 'index': return `${sign}${a.toFixed(0)}`;
    case 'ratio': return `${sign}${a.toFixed(2)}×`;
    case 'date': {
      const d = new Date(v);
      return d.getUTCMonth() === 0 ? String(d.getUTCFullYear()) : d.toLocaleDateString('en-US', { month: 'short', year: '2-digit', timeZone: 'UTC' }).replace(' ', " '");
    }
  }
}

const pctLabel = (v: number) => (v === 0 ? '0%' : v < 0.05 ? '<0.1%' : v < 10 ? `${v.toFixed(1)}%` : `${v.toFixed(0)}%`);
const figNo = (id: string) => id.replace(/\D/g, '');

export function FigureView({ fig, compact = false, numbered = true }: { fig: Figure; compact?: boolean; numbered?: boolean }) {
  return (
    <figure className={`fig fig-${fig.kind}${compact ? ' compact' : ''}`} id={compact ? undefined : fig.id}>
      <figcaption className="fig-head">
        {numbered && <span className="fig-no">Fig. {figNo(fig.id)}</span>}
        <h4>{fig.title}</h4>
      </figcaption>
      <div className="fig-body">
        {fig.kind === 'bars' && <Bars rows={fig.rows} unit={fig.unit} signed={fig.signed} compact={compact} />}
        {fig.kind === 'lines' && <Lines series={fig.series} log={fig.log} unit={fig.unit} baseline={fig.baseline} band={fig.band} marks={fig.marks} compact={compact} />}
        {fig.kind === 'histogram' && <Histogram bins={fig.bins} compact={compact} />}
        {fig.kind === 'scatter' && <Scatter points={fig.points} x={fig.x} y={fig.y} quadrants={fig.quadrants} compact={compact} />}
        {fig.kind === 'waffle' && <Waffle parts={fig.parts} compact={compact} />}
      </div>
      {!compact && (
        <p className="fig-cap">
          {fig.caption} <span className="fig-src">Source: CoinGecko API.</span>
        </p>
      )}
    </figure>
  );
}

/* ---------------- bars ---------------- */
function Bars({ rows, unit, signed, compact }: { rows: BarRow[]; unit: Unit; signed?: boolean; compact?: boolean }) {
  const shown = compact ? rows.slice(0, 7) : rows;
  const vals = shown.map((r) => r.value).filter(Number.isFinite);
  const lo = Math.min(0, ...vals), hi = Math.max(0, ...vals);
  const span = hi - lo || 1;
  const zero = ((0 - lo) / span) * 100;
  return (
    <div className="bars">
      {shown.map((r, i) => {
        const w = (Math.abs(r.value) / span) * 100;
        const left = r.value >= 0 ? zero : zero - w;
        return (
          <div className={`bar-row${r.highlight ? ' hl' : ''}`} key={r.label + i}>
            <div className="bar-label">
              {r.image && !compact && <img src={r.image} alt="" loading="lazy" />}
              <span className="bl-name">{r.label}</span>
              {r.note && !compact && <span className="bl-note">{r.note}</span>}
            </div>
            <div className="bar-track">
              {lo < 0 && <span className="bar-zero" style={{ left: `${zero}%` }} />}
              <motion.span
                className={`bar-fill${r.value < 0 ? ' neg' : ''}`}
                style={{ left: `${left}%`, background: r.color }}
                initial={{ width: 0 }}
                whileInView={{ width: `${Math.max(w, r.value === 0 ? 0 : 0.6)}%` }}
                viewport={{ once: true, margin: '-40px' }}
                transition={{ duration: 0.9, delay: Math.min(i * 0.04, 0.6), ease: [0.22, 1, 0.36, 1] }}
              />
            </div>
            <div className={`bar-val${signed ? (r.value > 0 ? ' up' : r.value < 0 ? ' down' : '') : ''}`}>{fmt(r.value, unit, signed)}</div>
          </div>
        );
      })}
      {compact && rows.length > shown.length && <div className="bar-more">+{rows.length - shown.length} more</div>}
    </div>
  );
}

/* ---------------- lines ---------------- */
function Lines({ series: rawSeries, log, unit, baseline, band, marks, compact }: { series: Series[]; log?: boolean; unit: Unit; baseline?: number; band?: { from: number; to: number; label: string }; marks?: { t: number; label: string }[]; compact?: boolean }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const h = compact ? 250 : Math.min(380, Math.max(260, w * 0.5));
  const m = { l: 6, r: 58, t: 14, b: 26 };
  const FLOOR = 0.01;
  const series = log ? rawSeries.map((s) => ({ ...s, points: s.points.map(([t, v]) => [t, Math.max(v, FLOOR)] as [number, number]) })) : rawSeries;
  const all = series.flatMap((s) => s.points);
  const sparse = Math.max(...series.map((s) => s.points.length)) < 12;
  const isTime = all.length > 0 && all[0][0] > 1e11;
  const xs = all.map((p) => p[0]), ys = all.map((p) => p[1]).filter(Number.isFinite);
  const x: any = isTime ? scaleTime().domain([new Date(Math.min(...xs)), new Date(Math.max(...xs))]).range([m.l, w - m.r]) : scaleLinear().domain([Math.min(...xs), Math.max(...xs)]).range([m.l, w - m.r]);
  const yLo = Math.min(...ys, baseline ?? Infinity), yHi = Math.max(...ys, baseline ?? -Infinity);
  const pad = (yHi - yLo) * 0.08 || 1;
  const y: any = log
    ? scaleLog().domain([FLOOR, Math.max(100, yHi)]).range([h - m.b, m.t]).clamp(true)
    : scaleLinear().domain([unit === 'pct' && yLo >= 0 ? 0 : yLo - pad, unit === 'pct' && yHi <= 100 && yHi > 60 ? 100 : yHi + pad]).nice(5).range([h - m.b, m.t]);
  const yTicks: number[] = log ? [0.01, 0.1, 1, 10, 100].filter((t) => t <= Math.max(100, yHi)) : y.ticks(5);
  const tickFmt = (t: number) => (unit === 'pct' ? `${t < 1 ? t : Math.round(t)}%` : fmt(t, unit));
  const mk = d3line<[number, number]>().x((p) => x(p[0] as any)).y((p) => y(p[1])).curve(sparse ? curveLinear : curveMonotoneX).defined((p) => Number.isFinite(p[1]));
  const [hover, setHover] = useState<number | null>(null);
  const ref0 = series.find((s) => s.highlight) ?? series[0];
  const xTicks = (x as any).ticks(compact ? 4 : Math.max(3, Math.floor(w / 140)));
  const fmtX = (t: number) => (isTime ? new Date(t).toLocaleDateString('en-US', { month: 'short', day: Math.abs(xs[xs.length - 1] - xs[0]) < 1000 * 86400 * 100 ? 'numeric' : undefined, year: Math.abs(xs[xs.length - 1] - xs[0]) > 1000 * 86400 * 200 ? '2-digit' : undefined, timeZone: 'UTC' }) : `${t}d`);

  function onMove(e: React.MouseEvent) {
    const rect = (e.currentTarget as SVGElement).getBoundingClientRect();
    const px = e.clientX - rect.left;
    const t = (x as any).invert(px);
    const tv = t instanceof Date ? t.getTime() : t;
    let best = 0, bd = Infinity;
    ref0.points.forEach((p, i) => { const d = Math.abs(p[0] - tv); if (d < bd) { bd = d; best = i; } });
    setHover(best);
  }
  const hp = hover !== null ? ref0.points[hover] : null;

  return (
    <div className="lines" ref={ref}>
      <div className="legend">
        {series.map((s) => (
          <span key={s.name} className={`lg${s.highlight ? ' hl' : ''}`}>
            <i style={{ background: s.dashed ? 'none' : s.color, borderTop: s.dashed ? `2px dashed ${s.color}` : undefined }} />
            {s.name}
          </span>
        ))}
      </div>
      <svg width={w} height={h} onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
        {band && (
          <g>
            <rect x={x(band.from as any)} y={m.t} width={Math.max(1, x(band.to as any) - x(band.from as any))} height={h - m.t - m.b} className="band" />
            <text x={(x(band.from as any) + x(band.to as any)) / 2} y={m.t + 14} textAnchor="middle" className="band-label">{band.label}</text>
          </g>
        )}
        {yTicks.map((t) => (
          <g key={t}>
            <line x1={m.l} x2={w - m.r} y1={y(t)} y2={y(t)} className="grid" />
            <text x={w - m.r + 8} y={y(t) + 4} className="tick">{tickFmt(t)}</text>
          </g>
        ))}
        {baseline !== undefined && <line x1={m.l} x2={w - m.r} y1={y(baseline)} y2={y(baseline)} className="baseline" />}
        {xTicks.map((t: any) => (
          <text key={+t} x={x(t)} y={h - 6} textAnchor="middle" className="tick">{fmtX(+t)}</text>
        ))}
        {marks?.map((mk_) => (
          <g key={mk_.t}>
            <line x1={x(mk_.t as any)} x2={x(mk_.t as any)} y1={m.t} y2={h - m.b} className="mark" />
            <text x={x(mk_.t as any) + 5} y={m.t + 10} className="mark-label">{mk_.label}</text>
          </g>
        ))}
        {[...series].sort((a, z) => Number(!!a.highlight) - Number(!!z.highlight)).map((s, i) => (
          <motion.path
            key={s.name}
            d={mk(s.points) ?? ''}
            fill="none"
            stroke={s.color}
            strokeWidth={s.highlight ? 2.6 : 1.6}
            strokeDasharray={s.dashed ? '5 5' : undefined}
            strokeLinejoin="round"
            strokeLinecap="round"
            initial={{ pathLength: 0, opacity: 0 }}
            whileInView={{ pathLength: 1, opacity: s.highlight || series.length < 3 ? 1 : 0.8 }}
            viewport={{ once: true }}
            transition={{ duration: 1.4, delay: i * 0.12, ease: [0.22, 1, 0.36, 1] }}
          />
        ))}
        {sparse && series.map((s) => s.points.map((p) => <circle key={s.name + p[0]} cx={x(p[0] as any)} cy={y(p[1])} r={3.2} fill={s.color} stroke="var(--paper)" strokeWidth={1.5} />))}
        {series.filter((s) => s.highlight).map((s) => {
          const last = s.points[s.points.length - 1];
          return last ? <circle key={s.name} cx={x(last[0] as any)} cy={y(last[1])} r={4} fill={s.color} className="end-dot" /> : null;
        })}
        {hp && (
          <g>
            <line x1={x(hp[0] as any)} x2={x(hp[0] as any)} y1={m.t} y2={h - m.b} className="cross" />
            {series.map((s) => {
              const p = s.points.reduce((b, q) => (Math.abs(q[0] - hp[0]) < Math.abs(b[0] - hp[0]) ? q : b), s.points[0]);
              return p ? <circle key={s.name} cx={x(p[0] as any)} cy={y(p[1])} r={3.5} fill={s.color} stroke="var(--paper)" strokeWidth={1.5} /> : null;
            })}
          </g>
        )}
      </svg>
      {hp && (
        <div className="tip" style={{ left: Math.min(x(hp[0] as any) + 12, w - 200), top: 40 }}>
          <div className="tip-h">{isTime ? new Date(hp[0]).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : `Day ${hp[0]}`}</div>
          {series.map((s) => {
            const p = s.points.reduce((b, q) => (Math.abs(q[0] - hp[0]) < Math.abs(b[0] - hp[0]) ? q : b), s.points[0]);
            return (
              <div key={s.name} className="tip-r">
                <i style={{ background: s.color }} />
                <span>{s.name}</span>
                <b>{p ? (log && p[1] <= FLOOR ? '<0.01%' : fmt(p[1], unit)) : '—'}</b>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* ---------------- histogram ---------------- */
function Histogram({ bins, compact }: { bins: { label: string; count: number; color?: string }[]; compact?: boolean }) {
  const max = Math.max(1, ...bins.map((b) => b.count));
  const total = bins.reduce((s, b) => s + b.count, 0);
  return (
    <div className="hist" style={{ height: compact ? 220 : 280 }}>
      {bins.map((bn, i) => (
        <div className="hist-col" key={bn.label}>
          <div className="hist-n">
            {bn.count.toLocaleString('en-US')}
            <small>{total ? `${Math.round((bn.count / total) * 100)}%` : ''}</small>
          </div>
          <div className="hist-bar-wrap">
            <motion.div
              className={`hist-bar${bn.count === max ? ' hl' : ''}`}
              initial={{ height: 0 }}
              whileInView={{ height: `${(bn.count / max) * 100}%` }}
              viewport={{ once: true }}
              transition={{ duration: 0.8, delay: i * 0.06, ease: [0.22, 1, 0.36, 1] }}
            />
          </div>
          <div className="hist-l">{bn.label}</div>
        </div>
      ))}
    </div>
  );
}

/* ---------------- scatter ---------------- */
function Scatter({ points, x: xa, y: ya, quadrants, compact }: { points: Point[]; x: Axis; y: Axis; quadrants?: { x: number; y: number }; compact?: boolean }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const h = compact ? 260 : Math.min(440, Math.max(300, w * 0.58));
  const m = { l: 48, r: 18, t: 16, b: 40 };
  const px = points.map((p) => p.x), py = points.map((p) => p.y);
  const isTime = xa.unit === 'date';
  const xd: [number, number] = [xa.min ?? Math.min(...px), xa.max ?? Math.max(...px)];
  const yd: [number, number] = [ya.min ?? Math.min(...py, quadrants?.y ?? Infinity), ya.max ?? Math.max(...py, quadrants?.y ?? -Infinity)];
  const xpad = isTime ? 0 : (xd[1] - xd[0]) * 0.05;
  const x: any = isTime ? scaleTime().domain(xd.map((d) => new Date(d))).range([m.l, w - m.r]) : scaleLinear().domain([xd[0] - xpad, xd[1] + xpad]).nice().range([m.l, w - m.r]);
  const y = scaleLinear().domain([yd[0] - (ya.min !== undefined ? 0 : (yd[1] - yd[0]) * 0.06), yd[1] + (ya.max !== undefined ? 0 : (yd[1] - yd[0]) * 0.06)]).nice().range([h - m.b, m.t]);
  const [hover, setHover] = useState<Point | null>(null);
  const sorted = useMemo(() => [...points].sort((a, z) => (z.r ?? 0.3) - (a.r ?? 0.3)), [points]);
  const R = (p: Point) => 3 + (p.r ?? 0.3) * (compact ? 12 : 18);
  // place labels for highlighted points, largest first, skipping any that would collide
  const labels: { label: string; x: number; y: number; anchor: 'start' | 'end' }[] = [];
  for (const p of [...points].filter((q) => q.highlight).sort((a, z) => (z.r ?? 0) - (a.r ?? 0))) {
    const cx = x(isTime ? new Date(p.x) : p.x), cy = y(p.y), wd = p.label.length * 6.6;
    const right = cx + R(p) + wd + 6 < w - m.r;
    const lx = right ? cx + R(p) + 4 : cx - R(p) - 4;
    const box = { x0: right ? lx : lx - wd, x1: right ? lx + wd : lx, y0: cy - 8, y1: cy + 6 };
    if (labels.some((l) => { const b = (l as any).box; return !(box.x1 < b.x0 || box.x0 > b.x1 || box.y1 < b.y0 || box.y0 > b.y1); })) continue;
    labels.push(Object.assign({ label: p.label, x: lx, y: cy + 4, anchor: right ? 'start' : 'end' } as const, { box }));
    if (labels.length >= 10) break;
  }
  return (
    <div className="scatter" ref={ref}>
      <svg width={w} height={h}>
        {y.ticks(5).map((t) => (
          <g key={t}>
            <line x1={m.l} x2={w - m.r} y1={y(t)} y2={y(t)} className="grid" />
            <text x={m.l - 8} y={y(t) + 4} textAnchor="end" className="tick">{fmt(t, ya.unit)}</text>
          </g>
        ))}
        {(x as any).ticks(Math.max(3, Math.floor(w / 130))).map((t: any) => (
          <text key={+t} x={(x as any)(t)} y={h - m.b + 18} textAnchor="middle" className="tick">{fmt(+t, xa.unit)}</text>
        ))}
        <text x={w - m.r} y={h - 4} textAnchor="end" className="axis-label">{xa.label} →</text>
        <text x={m.l} y={m.t - 4} className="axis-label">↑ {ya.label}</text>
        {quadrants && (
          <g>
            <line x1={(x as any)(quadrants.x)} x2={(x as any)(quadrants.x)} y1={m.t} y2={h - m.b} className="quad" />
            <line x1={m.l} x2={w - m.r} y1={y(quadrants.y)} y2={y(quadrants.y)} className="quad" />
          </g>
        )}
        {sorted.map((p, i) => (
          <motion.circle
            key={p.label + i}
            cx={(x as any)(isTime ? new Date(p.x) : p.x)}
            cy={y(p.y)}
            r={R(p)}
            className={`dot${p.highlight ? ' hl' : ''}`}
            initial={{ scale: 0, opacity: 0 }}
            whileInView={{ scale: 1, opacity: 1 }}
            viewport={{ once: true }}
            transition={{ duration: 0.5, delay: Math.min(i * 0.012, 0.8) }}
            onMouseEnter={() => setHover(p)}
            onMouseLeave={() => setHover(null)}
          />
        ))}
        {!compact && labels.map((l) => (
          <text key={'l' + l.label} x={l.x} y={l.y} className="dot-label" textAnchor={l.anchor}>{l.label}</text>
        ))}
      </svg>
      {hover && (
        <div className="tip" style={{ left: Math.min((x as any)(isTime ? new Date(hover.x) : hover.x) + 14, w - 190), top: Math.max(8, y(hover.y) - 30) }}>
          <div className="tip-h">{hover.label}</div>
          <div className="tip-r"><span>{xa.label}</span><b>{isTime ? new Date(hover.x).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : fmt(hover.x, xa.unit, true)}</b></div>
          <div className="tip-r"><span>{ya.label}</span><b>{fmt(hover.y, ya.unit, true)}</b></div>
        </div>
      )}
    </div>
  );
}

/* ---------------- waffle ---------------- */
function Waffle({ parts, compact }: { parts: { label: string; count: number; color: string; note?: string }[]; compact?: boolean }) {
  const total = parts.reduce((s, p) => s + p.count, 0) || 1;
  // a part under 1% would vanish from a 100-square grid; switch to 1,000 squares so it stays visible
  const fine = parts.some((p) => p.count > 0 && p.count / total < 0.01);
  const N = fine ? 1000 : 100;
  // largest-remainder rounding to exactly N squares; any non-zero part keeps at least one
  const raw = parts.map((p) => (p.count / total) * N);
  const cells = raw.map((r) => (r > 0 && r < 1 ? 1 : Math.floor(r)));
  let left = N - cells.reduce((a, b) => a + b, 0);
  raw.map((r, i) => ({ i, rem: r - Math.floor(r) })).sort((a, z) => z.rem - a.rem).forEach(({ i }) => { if (left > 0 && raw[i] >= 1) { cells[i]++; left--; } });
  if (left < 0) { const big = cells.indexOf(Math.max(...cells)); cells[big] += left; }
  const squares = cells.flatMap((n, i) => Array.from({ length: n }, () => i));
  return (
    <div className="waffle">
      <div className={`waffle-grid${fine ? ' fine' : ''}`}>
        {squares.map((pi, k) =>
          fine ? (
            <span key={k} className="sq" style={{ background: parts[pi].color }} />
          ) : (
            <motion.span
              key={k}
              className="sq"
              style={{ background: parts[pi].color }}
              initial={{ scale: 0.2, opacity: 0 }}
              whileInView={{ scale: 1, opacity: 1 }}
              viewport={{ once: true }}
              transition={{ duration: 0.35, delay: (k % 10) * 0.025 + Math.floor(k / 10) * 0.035 }}
            />
          ),
        )}
      </div>
      {fine && <div className="waffle-key">1 square = 0.1% of tokens</div>}
      <ul className="waffle-legend">
        {parts.map((p) => (
          <li key={p.label}>
            <i style={{ background: p.color }} />
            <div>
              <b>{p.label}</b> <span className="wl-n">{pctLabel((p.count / total) * 100)}</span>
              {!compact && <span className="wl-c"> · {Math.round(p.count).toLocaleString('en-US')} tokens</span>}
              {p.note && !compact && <small>{p.note}</small>}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
