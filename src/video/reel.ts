// Motion version of a story: a frame-deterministic canvas renderer. draw(ctx, t) paints the
// frame at time t (seconds), so the same story always produces the same video. Everything
// drawn comes from the story object, the same computed data as the article.
import { scaleLinear, scaleLog, scaleTime } from 'd3-scale';
import { line as d3line, curveMonotoneX, curveLinear } from 'd3-shape';
import type { Story, Figure } from '../stories/types';
import { fmt } from '../components/Charts';

export type Format = 'landscape' | 'square' | 'vertical';
export const FORMATS: Record<Format, { W: number; H: number; label: string; name: string }> = {
  landscape: { W: 1920, H: 1080, label: '16:9', name: 'Landscape' },
  square: { W: 1080, H: 1080, label: '1:1', name: 'Square' },
  vertical: { W: 1080, H: 1920, label: '9:16', name: 'Vertical' },
};

type Pal = Record<'paper' | 'paper2' | 'ink' | 'ink2' | 'muted' | 'dim' | 'rule' | 'ruleStrong' | 'faint' | 'signal' | 'up' | 'down', string>;
const PAL: Record<'light' | 'dark', Pal> = {
  light: { paper: '#efe9dc', paper2: '#e7e0d0', ink: '#14120f', ink2: '#2a2621', muted: '#5c5649', dim: '#8a8273', rule: 'rgba(20,18,15,.13)', ruleStrong: 'rgba(20,18,15,.32)', faint: 'rgba(20,18,15,.08)', signal: '#e2471a', up: '#2f7d22', down: '#c8321b' },
  dark: { paper: '#100f0d', paper2: '#191714', ink: '#efe9dc', ink2: '#d9cfbb', muted: '#a39b8d', dim: '#6f685d', rule: 'rgba(239,233,220,.12)', ruleStrong: 'rgba(239,233,220,.32)', faint: 'rgba(239,233,220,.07)', signal: '#e2471a', up: '#a6e27e', down: '#f0604d' },
};
const CSSVAR: Record<string, keyof Pal> = { '--paper': 'paper', '--paper-2': 'paper2', '--ink': 'ink', '--ink-2': 'ink2', '--muted': 'muted', '--dim': 'dim', '--rule': 'rule', '--rule-strong': 'ruleStrong', '--faint': 'faint', '--signal': 'signal', '--up': 'up', '--down': 'down' };

const SERIF = '"Instrument Serif", Georgia, serif';
const SANS = '"Bricolage Grotesque Variable", "Bricolage Grotesque", system-ui, sans-serif';
const MONO = '"Fragment Mono", ui-monospace, monospace';

export async function loadReelFonts() {
  const faces = [`400 40px ${SERIF}`, `italic 400 40px ${SERIF}`, `800 40px ${SANS}`, `600 40px ${SANS}`, `400 40px ${SANS}`, `400 20px ${MONO}`];
  await Promise.all(faces.map((f) => document.fonts.load(f).catch(() => null)));
}

export const DURATION = 16.5;
const SC = { title: 0, chart: 5.2, obs: 11, outro: 14 };

const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const ease = (t: number) => 1 - Math.pow(1 - clamp(t), 3);
const easeIO = (t: number) => { t = clamp(t); return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
const seg = (t: number, a: number, b: number) => clamp((t - a) / (b - a));
const plain = (s: string) => s.replace(/\*\*/g, '');

/* ---------------- text layout ---------------- */
type Tok = { s: string; num: boolean };
type Run = Tok & { x: number; w: number; wi: number };
type Line = { runs: Run[]; w: number };

function tokens(text: string): Tok[] {
  const out: Tok[] = [];
  for (const part of text.split(/(\*\*.+?\*\*)/g)) {
    if (!part) continue;
    const num = part.startsWith('**') && part.endsWith('**') && part.length > 4;
    const clean = num ? part.slice(2, -2) : part;
    for (const w of clean.split(/(\s+)/)) {
      if (!w) continue;
      out.push(/^\s+$/.test(w) ? { s: ' ', num: false } : { s: w, num });
    }
  }
  return out;
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number): Line[] {
  const words: Tok[][] = [];
  let cur: Tok[] = [];
  for (const t of tokens(text)) {
    if (t.s === ' ') { if (cur.length) words.push(cur); cur = []; } else cur.push(t);
  }
  if (cur.length) words.push(cur);
  const space = ctx.measureText(' ').width;
  const lines: Line[] = [];
  let line: Run[] = [], x = 0;
  words.forEach((w, wi) => {
    const ws = w.map((t) => ({ ...t, w: ctx.measureText(t.s).width }));
    const ww = ws.reduce((a, r) => a + r.w, 0);
    if (line.length && x + space + ww > maxW) { lines.push({ runs: line, w: x }); line = []; x = 0; }
    if (line.length) x += space;
    for (const r of ws) { line.push({ ...r, x, wi }); x += r.w; }
  });
  if (line.length) lines.push({ runs: line, w: x });
  return lines;
}

type Fit = { size: number; lh: number; lines: Line[]; h: number; font: (s: number) => string };
function fit(ctx: CanvasRenderingContext2D, text: string, font: (s: number) => string, maxW: number, maxH: number, start: number, min: number, lhMul: number, maxLines = 99): Fit {
  let size = start;
  for (;;) {
    ctx.font = font(size);
    const lines = wrap(ctx, text, maxW);
    const lh = size * lhMul;
    if ((lines.length * lh <= maxH && lines.length <= maxLines) || size <= min) return { size, lh, lines, h: lines.length * lh, font };
    size = Math.max(min, size * 0.94);
  }
}

function ellipsize(ctx: CanvasRenderingContext2D, s: string, maxW: number) {
  if (ctx.measureText(s).width <= maxW) return s;
  let t = s;
  while (t.length > 1 && ctx.measureText(t + '…').width > maxW) t = t.slice(0, -1);
  return t + '…';
}

/* ---------------- the reel ---------------- */
export type Reel = { W: number; H: number; duration: number; draw: (ctx: CanvasRenderingContext2D, t: number) => void };

export function createReel(story: Story, figId: string, theme: 'light' | 'dark', format: Format): Reel {
  const { W, H } = FORMATS[format];
  const P = PAL[theme];
  const S = Math.min(W, H) / 1080;
  const land = format === 'landscape';
  const M = (land ? 96 : 72) * S;
  const col = (c?: string) => {
    if (!c) return P.ink;
    const m = c.match(/var\((--[a-z0-9-]+)/);
    return m && CSSVAR[m[1]] ? P[CSSVAR[m[1]]] : c;
  };
  const figs = story.body.flatMap((b) => (b.type === 'fig' ? [b.fig] : []));
  const fig = figs.find((f) => f.id === figId) ?? figs[0];
  const figNo = fig ? fig.id.replace(/\D/g, '') : '';
  const obsForFig = story.observations.find((o) => o.fig === fig?.id) ?? story.observations[0];
  const obsList = story.observations.filter((o) => o !== obsForFig).slice(0, 3);
  const when = new Date(story.generatedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  const headline = plain(story.headline);

  const headerH = 92 * S, footerH = 64 * S;
  const top = M * 0.8 + headerH + 40 * S;
  const bottom = H - M * 0.7 - footerH;

  let GA = 1;
  const alpha = (ctx: CanvasRenderingContext2D, a: number) => (ctx.globalAlpha = clamp(GA * a));
  const spacing = (ctx: CanvasRenderingContext2D, px: number) => { if ('letterSpacing' in ctx) (ctx as any).letterSpacing = `${px}px`; };
  const condensed = (ctx: CanvasRenderingContext2D, on: boolean) => { if ('fontStretch' in ctx) (ctx as any).fontStretch = on ? 'condensed' : 'normal'; };

  function drawRich(ctx: CanvasRenderingContext2D, f: Fit, x: number, y: number, family: string, color: string, reveal?: (wi: number) => number, align: 'left' | 'center' = 'left', boxW = 0) {
    f.lines.forEach((ln, i) => {
      const base = y + i * f.lh + f.size * 0.82;
      const ox = align === 'center' ? x + (boxW - ln.w) / 2 : x;
      for (const r of ln.runs) {
        const k = reveal ? reveal(r.wi) : 1;
        if (k <= 0) continue;
        alpha(ctx, k);
        ctx.fillStyle = color;
        const fontStr = f.font(f.size);
        ctx.font = r.num && family === SANS ? fontStr.replace(/^\d+/, "600") : fontStr;
        ctx.fillText(r.s, ox + r.x, base + (1 - k) * f.size * 0.35);
        if (r.num) {
          ctx.fillStyle = P.signal;
          ctx.fillRect(ox + r.x, base + f.size * 0.13, r.w * k, Math.max(2, f.size * 0.055));
        }
      }
    });
    alpha(ctx, 1);
  }

  function logoMark(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, k = 1) {
    const s = size / 32;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);
    ctx.fillStyle = P.ink;
    ctx.beginPath();
    (ctx as any).roundRect ? (ctx as any).roundRect(0.5, 0.5, 31, 31, 7) : ctx.rect(0.5, 0.5, 31, 31);
    ctx.fill();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = 2.1;
    const stroke = (pts: number[][], color: string, a: number, frac: number) => {
      if (frac <= 0) return;
      let total = 0;
      for (let i = 1; i < pts.length; i++) total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      let left = total * frac;
      ctx.strokeStyle = color; ctx.globalAlpha = GA * a;
      ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length && left > 0; i++) {
        const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
        const f = Math.min(1, left / d);
        ctx.lineTo(pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * f, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * f);
        left -= d;
      }
      ctx.stroke();
    };
    stroke([[6, 12.5], [12, 12.5], [15.5, 9], [19, 11], [25.5, 5.5]], P.signal, 1, ease(k * 1.6));
    stroke([[6, 18], [26, 18]], P.paper, 1, ease(k * 1.6 - 0.25));
    stroke([[6, 23.5], [20, 23.5]], P.paper, 0.55, ease(k * 1.6 - 0.4));
    const dot = ease((k - 0.55) * 3);
    if (dot > 0) { ctx.globalAlpha = GA; ctx.fillStyle = P.signal; ctx.beginPath(); ctx.arc(25.5, 5.5, 2.2 * dot, 0, Math.PI * 2); ctx.fill(); }
    ctx.restore();
    alpha(ctx, 1);
  }

  function wordmark(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, align: 'left' | 'center' = 'left') {
    condensed(ctx, true);
    ctx.font = `800 ${size}px ${SANS}`;
    const a = 'MARKET';
    const aw = ctx.measureText(a).width;
    condensed(ctx, false);
    ctx.font = `italic 400 ${size * 1.2}px ${SERIF}`;
    const bw = ctx.measureText('Story').width;
    const gap = size * 0.28;
    const x0 = align === 'center' ? x - (aw + gap + bw) / 2 : x;
    condensed(ctx, true);
    ctx.font = `800 ${size}px ${SANS}`;
    ctx.fillStyle = P.ink;
    ctx.fillText(a, x0, y);
    condensed(ctx, false);
    ctx.font = `italic 400 ${size * 1.2}px ${SERIF}`;
    ctx.fillStyle = P.signal;
    ctx.fillText('Story', x0 + aw + gap, y);
  }

  function header(ctx: CanvasRenderingContext2D, t: number) {
    const y = M * 0.8;
    const k = ease(seg(t, 0, 0.6));
    alpha(ctx, k);
    logoMark(ctx, M, y, 46 * S, seg(t, 0, 1.2));
    alpha(ctx, k);
    wordmark(ctx, M + 62 * S, y + 34 * S, 26 * S);
    ctx.font = `400 ${16 * S}px ${MONO}`;
    spacing(ctx, 2.4 * S);
    ctx.fillStyle = P.signal;
    ctx.textAlign = 'right';
    ctx.fillText(story.kicker.toUpperCase(), W - M, y + 30 * S);
    ctx.textAlign = 'left';
    spacing(ctx, 0);
    alpha(ctx, 1);
    const rw = (W - 2 * M) * easeIO(seg(t, 0.1, 0.9));
    ctx.fillStyle = P.ruleStrong;
    ctx.fillRect(M, y + headerH - 6 * S, rw, Math.max(1, 1.5 * S));
    ctx.fillRect(M, y + headerH, rw, Math.max(1, 1.5 * S));
  }

  function footer(ctx: CanvasRenderingContext2D, t: number) {
    const y = H - M * 0.7;
    alpha(ctx, ease(seg(t, 0.3, 1)));
    ctx.fillStyle = P.rule;
    ctx.fillRect(M, y - footerH + 12 * S, W - 2 * M, Math.max(1, S));
    ctx.font = `400 ${15 * S}px ${MONO}`;
    spacing(ctx, 1.2 * S);
    ctx.fillStyle = P.muted;
    ctx.fillText(`DATA: COINGECKO API · ${when.toUpperCase()}`, M, y - 14 * S);
    ctx.textAlign = 'right';
    ctx.fillText('MARKET-STORY.VERCEL.APP', W - M, y - 14 * S);
    ctx.textAlign = 'left';
    spacing(ctx, 0);
    alpha(ctx, 1);
  }

  // scene visibility: fade in at a, out before b
  const vis = (t: number, a: number, b: number, first = false, last = false) =>
    Math.min(first ? 1 : ease(seg(t, a, a + 0.45)), last ? 1 : 1 - ease(seg(t, b - 0.4, b)));

  /* ----- scene 1: headline + stat ----- */
  const stat = parseStat(story.share.value);
  function sceneTitle(ctx: CanvasRenderingContext2D, t: number) {
    const areaH = bottom - top;
    const headW = land ? (W - 2 * M) * 0.58 : W - 2 * M;
    const headMaxH = land ? areaH : areaH * (format === 'vertical' ? 0.5 : 0.52);
    const f = fit(ctx, headline, (s) => `400 ${s}px ${SERIF}`, headW, headMaxH, (land ? 128 : format === 'vertical' ? 138 : 104) * S, 44 * S, 1.0);
    const hy = land ? top + (areaH - f.h) / 2 - 20 * S : top + 10 * S;
    drawRich(ctx, f, M, hy, SERIF, P.ink, (wi) => ease(seg(t, 0.45 + wi * 0.075, 0.95 + wi * 0.075)));

    // stat column
    const sx = land ? M + headW + 80 * S : M;
    const sw = land ? W - M - sx : W - 2 * M;
    const sTop = land ? top + areaH * 0.18 : format === 'vertical' ? Math.max(hy + f.h + 120 * S, top + areaH * 0.56) : hy + f.h + 50 * S;
    const k = ease(seg(t, 2.3, 3.9));
    if (land) { alpha(ctx, ease(seg(t, 2.0, 2.6))); ctx.fillStyle = P.rule; ctx.fillRect(sx - 40 * S, top + 20 * S, Math.max(1, S), areaH * 0.8 * ease(seg(t, 2.0, 2.8))); }
    alpha(ctx, ease(seg(t, 2.3, 2.7)));
    condensed(ctx, true);
    let ss = (land ? 230 : format === 'vertical' ? 260 : 200) * S;
    ctx.font = `800 ${ss}px ${SANS}`;
    while (ctx.measureText(story.share.value).width > sw && ss > 60 * S) { ss *= 0.94; ctx.font = `800 ${ss}px ${SANS}`; }
    ctx.fillStyle = P.signal;
    ctx.fillText(stat.at(k), sx, sTop + ss * 0.82);
    condensed(ctx, false);
    const lf = fit(ctx, story.share.label, (s) => `italic 400 ${s}px ${SERIF}`, sw, (land ? 220 : 170) * S, (land ? 40 : 46) * S, 22 * S, 1.15);
    drawRich(ctx, lf, sx, sTop + ss * 0.95 + 14 * S, SERIF, P.ink2, () => ease(seg(t, 3.2, 3.9)));
    ctx.font = `italic 400 ${lf.size}px ${SERIF}`;
    alpha(ctx, 1);
  }

  /* ----- scene 2: the chart ----- */
  function sceneChart(ctx: CanvasRenderingContext2D, t: number) {
    if (!fig) return;
    const t0 = SC.chart;
    alpha(ctx, ease(seg(t, t0 + 0.1, t0 + 0.6)));
    ctx.font = `400 ${17 * S}px ${MONO}`;
    spacing(ctx, 2.4 * S);
    ctx.fillStyle = P.signal;
    ctx.fillText(`FIG. ${figNo}`, M, top + 16 * S);
    spacing(ctx, 0);
    const tf = fit(ctx, fig.title, (s) => `600 ${s}px ${SANS}`, W - 2 * M, 120 * S, (land ? 42 : 46) * S, 26 * S, 1.15, 2);
    drawRich(ctx, tf, M, top + 32 * S, SANS, P.ink, () => ease(seg(t, t0 + 0.15, t0 + 0.7)));
    alpha(ctx, ease(seg(t, t0 + 0.3, t0 + 0.8)));
    ctx.fillStyle = P.ink;
    const ruleY = top + 32 * S + tf.h + 22 * S;
    ctx.fillRect(M, ruleY, (W - 2 * M) * easeIO(seg(t, t0 + 0.2, t0 + 0.9)), Math.max(2, 2.5 * S));

    const obsText = obsForFig?.text ?? '';
    const of = obsText ? fit(ctx, obsText, (s) => `400 ${s}px ${SERIF}`, W - 2 * M, (format === 'vertical' ? 360 : land ? 120 : 170) * S, (format === 'vertical' ? 48 : land ? 38 : 38) * S, 24 * S, 1.2) : null;
    const obsH = of ? of.h + 30 * S : 0;
    const box = { x: M, y: ruleY + 34 * S, w: W - 2 * M, h: bottom - ruleY - 34 * S - obsH - 20 * S };
    const p = easeIO(seg(t, t0 + 0.6, t0 + 3.6));
    alpha(ctx, 1);
    ctx.save();
    drawFigure(ctx, fig, box, p, t - t0);
    ctx.restore();
    if (of) drawRich(ctx, of, M, bottom - of.h, SERIF, P.ink, (wi) => ease(seg(t, t0 + 3.5 + wi * 0.03, t0 + 4.0 + wi * 0.03)));
  }

  /* ----- scene 3: observations ----- */
  function sceneObs(ctx: CanvasRenderingContext2D, t: number) {
    const t0 = SC.obs;
    const list = obsList.length ? obsList : story.observations.slice(0, 3);
    alpha(ctx, ease(seg(t, t0 + 0.1, t0 + 0.5)));
    ctx.font = `400 ${18 * S}px ${MONO}`;
    spacing(ctx, 2.6 * S);
    ctx.fillStyle = P.signal;
    ctx.fillText('WHAT THE DATA SHOWS', M, top + 18 * S);
    spacing(ctx, 0);
    alpha(ctx, 1);
    const areaTop = top + 60 * S, areaH = bottom - areaTop;
    const idxW = 74 * S, tw = W - 2 * M - idxW;
    // one font size for all items so they read as a set
    let size = (format === 'vertical' ? 58 : land ? 50 : 44) * S;
    let fits: Fit[] = [];
    for (;;) {
      fits = list.map((o) => fit(ctx, o.text, (s) => `400 ${s}px ${SERIF}`, tw, 9e9, size, size, 1.2));
      const total = fits.reduce((a, f) => a + f.h, 0) + (list.length - 1) * 44 * S;
      if (total <= areaH || size < 22 * S) break;
      size *= 0.94;
    }
    const total = fits.reduce((a, f) => a + f.h, 0) + (list.length - 1) * 44 * S;
    let y = areaTop + Math.max(0, (areaH - total) / 2.4);
    list.forEach((_, i) => {
      const a = t0 + 0.35 + i * 0.55;
      const k = ease(seg(t, a, a + 0.5));
      alpha(ctx, k);
      ctx.fillStyle = P.ruleStrong;
      ctx.fillRect(M, y - 20 * S, (W - 2 * M) * easeIO(seg(t, a - 0.1, a + 0.5)), Math.max(1, S));
      ctx.font = `400 ${20 * S}px ${MONO}`;
      ctx.fillStyle = P.signal;
      ctx.fillText(String(i + 1).padStart(2, '0'), M, y + fits[i].size * 0.72);
      drawRich(ctx, fits[i], M + idxW, y, SERIF, P.ink, (wi) => ease(seg(t, a + wi * 0.02, a + 0.45 + wi * 0.02)));
      y += fits[i].h + 44 * S;
    });
    alpha(ctx, 1);
  }

  /* ----- scene 4: outro ----- */
  function sceneOutro(ctx: CanvasRenderingContext2D, t: number) {
    const t0 = SC.outro;
    const cy = H / 2 - (format === 'vertical' ? 120 : 80) * S;
    const L = 150 * S;
    alpha(ctx, ease(seg(t, t0 + 0.1, t0 + 0.5)));
    logoMark(ctx, W / 2 - L / 2, cy - L, L, seg(t, t0 + 0.1, t0 + 1.4));
    alpha(ctx, ease(seg(t, t0 + 0.4, t0 + 0.9)));
    wordmark(ctx, W / 2, cy + 120 * S, (format === 'vertical' ? 96 : 88) * S, 'center');
    alpha(ctx, ease(seg(t, t0 + 0.8, t0 + 1.3)));
    ctx.textAlign = 'center';
    ctx.font = `italic 400 ${44 * S}px ${SERIF}`;
    ctx.fillStyle = P.ink2;
    ctx.fillText('Every market has a story. We write it from the data.', W / 2, cy + 200 * S, W - 2 * M);
    alpha(ctx, ease(seg(t, t0 + 1.1, t0 + 1.6)));
    ctx.font = `400 ${24 * S}px ${MONO}`;
    spacing(ctx, 2 * S);
    ctx.fillStyle = P.signal;
    ctx.fillText('MARKET-STORY.VERCEL.APP', W / 2, cy + 280 * S);
    ctx.fillStyle = P.muted;
    ctx.font = `400 ${17 * S}px ${MONO}`;
    ctx.fillText(`DATA PROVIDED BY COINGECKO · GENERATED ${when.toUpperCase()}`, W / 2, cy + 330 * S, W - 2 * M);
    spacing(ctx, 0);
    ctx.textAlign = 'left';
    alpha(ctx, 1);
  }

  /* ----- figures ----- */
  function drawFigure(ctx: CanvasRenderingContext2D, f: Figure, b: Box, p: number, lt: number) {
    switch (f.kind) {
      case 'bars': return bars(ctx, f, b, p);
      case 'histogram': return histogram(ctx, f, b, p);
      case 'lines': return lines(ctx, f, b, p);
      case 'scatter': return scatter(ctx, f, b, p);
      case 'waffle': return waffle(ctx, f, b, p, lt);
    }
  }

  function bars(ctx: CanvasRenderingContext2D, f: Extract<Figure, { kind: 'bars' }>, b: Box, p: number) {
    const rowH = clamp(b.h / f.rows.length, 40 * S, 74 * S);
    const n = Math.max(1, Math.min(f.rows.length, Math.floor(b.h / rowH)));
    const rows = f.rows.slice(0, n);
    const vals = rows.map((r) => r.value).filter(Number.isFinite);
    const lo = Math.min(0, ...vals), hi = Math.max(0, ...vals, f.max ?? 0), span = hi - lo || 1;
    const labelW = b.w * (land ? 0.27 : 0.34), valW = 150 * S;
    const tx = b.x + labelW + 18 * S, tw = b.w - labelW - valW - 36 * S;
    const zero = tx + ((0 - lo) / span) * tw;
    const anyHl = rows.some((r) => r.highlight);
    const nameSize = Math.min(26 * S, rowH * 0.4);
    rows.forEach((r, i) => {
      const y = b.y + i * rowH;
      const k = ease(seg(p, (i / n) * 0.45, (i / n) * 0.45 + 0.55));
      alpha(ctx, ease(k * 2));
      ctx.fillStyle = P.faint;
      ctx.fillRect(b.x, y + rowH - 1, b.w, Math.max(1, S));
      const showNote = r.note && rowH > 56 * S;
      ctx.font = `600 ${nameSize}px ${SANS}`;
      ctx.fillStyle = anyHl && !r.highlight ? P.muted : P.ink;
      ctx.fillText(ellipsize(ctx, r.label, labelW), b.x, y + (showNote ? rowH * 0.46 : rowH * 0.62));
      if (showNote) {
        ctx.font = `400 ${Math.min(15 * S, rowH * 0.22)}px ${MONO}`;
        ctx.fillStyle = P.dim;
        ctx.fillText(ellipsize(ctx, r.note!, labelW), b.x, y + rowH * 0.8);
      }
      const v = Number.isFinite(r.value) ? r.value : 0;
      const w = (Math.abs(v) / span) * tw * k;
      const bh = rowH * 0.42;
      ctx.fillStyle = r.highlight ? P.signal : v < 0 ? P.down : col(r.color) || P.ink;
      ctx.globalAlpha = GA * ease(k * 2) * (anyHl && !r.highlight ? 0.32 : r.highlight ? 1 : 0.85);
      ctx.fillRect(v >= 0 ? zero : zero - w, y + (rowH - bh) / 2, Math.max(w, v ? 2 * S : 0), bh);
      alpha(ctx, ease(k * 2));
      ctx.font = `400 ${Math.min(22 * S, rowH * 0.36)}px ${MONO}`;
      ctx.fillStyle = f.signed ? (v > 0 ? P.up : v < 0 ? P.down : P.ink) : P.ink;
      ctx.textAlign = 'right';
      ctx.fillText(fmt(v * k, f.unit, f.signed), b.x + b.w, y + rowH * 0.62);
      ctx.textAlign = 'left';
    });
    if (lo < 0) { alpha(ctx, 1); ctx.fillStyle = P.ruleStrong; ctx.fillRect(zero, b.y, Math.max(1, S), n * rowH); }
    alpha(ctx, 1);
  }

  function histogram(ctx: CanvasRenderingContext2D, f: Extract<Figure, { kind: 'histogram' }>, b: Box, p: number) {
    const n = f.bins.length;
    const max = Math.max(1, ...f.bins.map((x) => x.count));
    const total = f.bins.reduce((a, x) => a + x.count, 0) || 1;
    const gap = 14 * S, cw = (b.w - gap * (n - 1)) / n;
    const topPad = 70 * S, botPad = 62 * S;
    const area = b.h - topPad - botPad;
    f.bins.forEach((bin, i) => {
      const k = ease(seg(p, i * 0.07, i * 0.07 + 0.6));
      const x = b.x + i * (cw + gap);
      const h = (bin.count / max) * area * k;
      const by = b.y + topPad + area - h;
      alpha(ctx, bin.count === max ? 1 : 0.85);
      ctx.fillStyle = bin.count === max ? P.signal : P.ink;
      ctx.fillRect(x, by, cw, h);
      alpha(ctx, ease(seg(k, 0.4, 1)));
      ctx.textAlign = 'center';
      ctx.fillStyle = P.ink;
      ctx.font = `400 ${Math.min(26 * S, cw * 0.3)}px ${MONO}`;
      ctx.fillText(Math.round(bin.count * k).toLocaleString('en-US'), x + cw / 2, by - 30 * S);
      ctx.fillStyle = P.dim;
      ctx.font = `400 ${Math.min(16 * S, cw * 0.2)}px ${MONO}`;
      ctx.fillText(`${Math.round((bin.count / total) * 100)}%`, x + cw / 2, by - 10 * S);
      alpha(ctx, ease(p * 3));
      ctx.fillStyle = P.muted;
      ctx.font = `400 ${Math.min(16 * S, cw * 0.17)}px ${MONO}`;
      const words = bin.label.split(' ');
      const l1 = ctx.measureText(bin.label).width > cw && words.length > 1 ? [words.slice(0, Math.ceil(words.length / 2)).join(' '), words.slice(Math.ceil(words.length / 2)).join(' ')] : [bin.label];
      l1.forEach((s, j) => ctx.fillText(s, x + cw / 2, b.y + b.h - botPad + 28 * S + j * 20 * S));
      ctx.textAlign = 'left';
    });
    alpha(ctx, 1);
    ctx.fillStyle = P.ruleStrong;
    ctx.fillRect(b.x, b.y + topPad + area, b.w, Math.max(1, 1.5 * S));
  }

  function lines(ctx: CanvasRenderingContext2D, f: Extract<Figure, { kind: 'lines' }>, b: Box, p: number) {
    const FLOOR = 0.01;
    const series = f.log ? f.series.map((s) => ({ ...s, points: s.points.map(([x, v]) => [x, Math.max(v, FLOOR)] as [number, number]) })) : f.series;
    // legend layout first, wrapping onto extra rows when it is wider than the chart
    ctx.font = `600 ${20 * S}px ${SANS}`;
    const leg: { s: (typeof series)[number]; x: number; row: number }[] = [];
    let lxx = 0, row = 0;
    for (const sr of series) {
      const w = 34 * S + ctx.measureText(sr.name).width;
      if (lxx > 0 && lxx + w > b.w) { row++; lxx = 0; }
      leg.push({ s: sr, x: lxx, row });
      lxx += w + 30 * S;
    }
    const legendH = (row + 1) * 34 * S + 14 * S;
    const m = { l: 4 * S, r: 110 * S, t: legendH + 14 * S, b: 44 * S };
    const all = series.flatMap((s) => s.points);
    if (!all.length) return;
    const xs = all.map((q) => q[0]), ys = all.map((q) => q[1]).filter(Number.isFinite);
    const isTime = xs[0] > 1e11;
    const x0 = b.x + m.l, x1 = b.x + b.w - m.r, y0 = b.y + b.h - m.b, y1 = b.y + m.t;
    const x: any = isTime ? scaleTime().domain([new Date(Math.min(...xs)), new Date(Math.max(...xs))]).range([x0, x1]) : scaleLinear().domain([Math.min(...xs), Math.max(...xs)]).range([x0, x1]);
    const yLo = Math.min(...ys, f.baseline ?? Infinity), yHi = Math.max(...ys, f.baseline ?? -Infinity);
    const pad = (yHi - yLo) * 0.08 || 1;
    const y: any = f.log ? scaleLog().domain([FLOOR, Math.max(100, yHi)]).range([y0, y1]).clamp(true) : scaleLinear().domain([f.unit === 'pct' && yLo >= 0 ? 0 : yLo - pad, f.unit === 'pct' && yHi <= 100 && yHi > 60 ? 100 : yHi + pad]).nice(5).range([y0, y1]);
    const yTicks: number[] = f.log ? [0.01, 0.1, 1, 10, 100] : y.ticks(5);
    const sparse = Math.max(...series.map((s) => s.points.length)) < 12;
    const span = Math.max(...xs) - Math.min(...xs);

    // legend
    leg.forEach(({ s: sr, x: ox, row: r }, i) => {
      const lx = b.x + ox, ly = b.y + r * 34 * S;
      alpha(ctx, ease(seg(p, i * 0.05, i * 0.05 + 0.2)));
      ctx.fillStyle = col(sr.color);
      if (sr.dashed) { for (let d = 0; d < 3; d++) ctx.fillRect(lx + d * 9 * S, ly + 14 * S, 5 * S, 3 * S); } else ctx.fillRect(lx, ly + 13 * S, 24 * S, 4 * S);
      ctx.fillStyle = sr.highlight ? P.ink : P.muted;
      ctx.font = `${sr.highlight ? 600 : 400} ${20 * S}px ${SANS}`;
      ctx.fillText(sr.name, lx + 34 * S, ly + 21 * S);
    });

    // grid
    alpha(ctx, ease(p * 4));
    ctx.font = `400 ${16 * S}px ${MONO}`;
    yTicks.forEach((tk) => {
      ctx.fillStyle = P.rule;
      for (let gx = x0; gx < x1; gx += 8 * S) ctx.fillRect(gx, y(tk), 3 * S, Math.max(1, S));
      ctx.fillStyle = P.dim;
      ctx.fillText(f.unit === 'pct' ? `${tk < 1 ? tk : Math.round(tk)}%` : fmt(tk, f.unit), x1 + 14 * S, y(tk) + 5 * S);
    });
    ctx.textAlign = 'center';
    (x.ticks(land ? 6 : 4) as any[]).forEach((tk) => {
      const v = +tk;
      const label = isTime ? new Date(v).toLocaleDateString('en-US', { month: 'short', day: span < 100 * 864e5 ? 'numeric' : undefined, year: span > 200 * 864e5 ? '2-digit' : undefined, timeZone: 'UTC' }) : `${v}d`;
      ctx.fillStyle = P.dim;
      ctx.fillText(label, x(tk), y0 + 30 * S);
    });
    ctx.textAlign = 'left';
    if (f.baseline !== undefined) { ctx.fillStyle = P.ruleStrong; ctx.fillRect(x0, y(f.baseline), x1 - x0, Math.max(1, 1.5 * S)); }
    if (f.band && p > 0.3) {
      alpha(ctx, ease(seg(p, 0.3, 0.6)));
      ctx.fillStyle = 'rgba(226,71,26,0.12)';
      ctx.fillRect(x(f.band.from), y1, Math.max(2, x(f.band.to) - x(f.band.from)), y0 - y1);
      ctx.fillStyle = P.signal;
      ctx.font = `400 ${16 * S}px ${MONO}`;
      ctx.textAlign = 'center';
      ctx.fillText(f.band.label, (x(f.band.from) + x(f.band.to)) / 2, y1 + 22 * S);
      ctx.textAlign = 'left';
    }

    // series, revealed left to right
    const cut = x0 + (x1 - x0) * p;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x0 - 10 * S, b.y, cut - x0 + 10 * S, b.h);
    ctx.clip();
    const ordered = [...series].sort((a, z) => Number(!!a.highlight) - Number(!!z.highlight));
    for (const s of ordered) {
      alpha(ctx, s.highlight || series.length < 3 ? 1 : 0.8);
      ctx.strokeStyle = col(s.color);
      ctx.lineWidth = (s.highlight ? 4 : 2.4) * S;
      ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      ctx.setLineDash(s.dashed ? [9 * S, 8 * S] : []);
      ctx.beginPath();
      d3line<[number, number]>().x((q) => x(q[0])).y((q) => y(q[1])).defined((q) => Number.isFinite(q[1])).curve(sparse ? curveLinear : curveMonotoneX).context(ctx)(s.points);
      ctx.stroke();
      ctx.setLineDash([]);
      if (sparse) for (const q of s.points) { ctx.fillStyle = col(s.color); ctx.beginPath(); ctx.arc(x(q[0]), y(q[1]), 5 * S, 0, Math.PI * 2); ctx.fill(); }
    }
    ctx.restore();
    // marks and end dots once the line reaches them
    for (const mk of f.marks ?? []) {
      const mx = x(mk.t);
      if (mx > cut) continue;
      alpha(ctx, 1);
      ctx.fillStyle = P.signal;
      for (let gy = y1; gy < y0; gy += 9 * S) ctx.fillRect(mx, gy, Math.max(1, 1.5 * S), 4 * S);
      ctx.font = `400 ${16 * S}px ${MONO}`;
      ctx.fillText(mk.label, mx + 8 * S, y1 + 14 * S);
    }
    if (p >= 0.98) {
      for (const s of series.filter((q) => q.highlight)) {
        const last = s.points[s.points.length - 1];
        if (!last) continue;
        alpha(ctx, 1);
        ctx.fillStyle = col(s.color);
        ctx.beginPath(); ctx.arc(x(last[0]), y(last[1]), 7 * S, 0, Math.PI * 2); ctx.fill();
      }
    }
    alpha(ctx, 1);
  }

  function scatter(ctx: CanvasRenderingContext2D, f: Extract<Figure, { kind: 'scatter' }>, b: Box, p: number) {
    const m = { l: 86 * S, r: 20 * S, t: 34 * S, b: 78 * S };
    const pts = f.points;
    if (!pts.length) return;
    const isTime = f.x.unit === 'date';
    const px = pts.map((q) => q.x), py = pts.map((q) => q.y);
    const xd: [number, number] = [f.x.min ?? Math.min(...px), f.x.max ?? Math.max(...px)];
    const yd: [number, number] = [f.y.min ?? Math.min(...py, f.quadrants?.y ?? Infinity), f.y.max ?? Math.max(...py, f.quadrants?.y ?? -Infinity)];
    const x0 = b.x + m.l, x1 = b.x + b.w - m.r, y0 = b.y + b.h - m.b, y1 = b.y + m.t;
    const xpad = isTime ? 0 : (xd[1] - xd[0]) * 0.05;
    const x: any = isTime ? scaleTime().domain(xd.map((d) => new Date(d))).range([x0, x1]) : scaleLinear().domain([xd[0] - xpad, xd[1] + xpad]).nice().range([x0, x1]);
    const yr = yd[1] - yd[0];
    const y: any = scaleLinear().domain([yd[0] - (f.y.min !== undefined ? 0 : yr * 0.06), yd[1] + (f.y.max !== undefined ? 0 : yr * 0.06)]).nice().range([y0, y1]);
    const X = (q: { x: number }) => x(isTime ? new Date(q.x) : q.x);

    alpha(ctx, ease(p * 4));
    ctx.font = `400 ${16 * S}px ${MONO}`;
    (y.ticks(5) as number[]).forEach((tk) => {
      ctx.fillStyle = P.rule;
      for (let gx = x0; gx < x1; gx += 8 * S) ctx.fillRect(gx, y(tk), 3 * S, Math.max(1, S));
      ctx.fillStyle = P.dim;
      ctx.textAlign = 'right';
      ctx.fillText(fmt(tk, f.y.unit), x0 - 12 * S, y(tk) + 5 * S);
    });
    ctx.textAlign = 'center';
    (x.ticks(land ? 6 : 4) as any[]).forEach((tk) => ctx.fillText(fmt(+tk, f.x.unit), x(tk), y0 + 30 * S));
    ctx.textAlign = 'right';
    ctx.fillStyle = P.muted;
    ctx.fillText(`${f.x.label} →`, x1, y0 + 62 * S);
    ctx.textAlign = 'left';
    ctx.fillText(`↑ ${f.y.label}`, x0, y1 - 12 * S);
    if (f.quadrants) {
      ctx.fillStyle = P.ruleStrong;
      const qx = x(isTime ? new Date(f.quadrants.x) : f.quadrants.x), qy = y(f.quadrants.y);
      for (let gy = y1; gy < y0; gy += 10 * S) ctx.fillRect(qx, gy, Math.max(1, 1.5 * S), 5 * S);
      for (let gx = x0; gx < x1; gx += 10 * S) ctx.fillRect(gx, qy, 5 * S, Math.max(1, 1.5 * S));
    }
    const order = [...pts].sort((a, z) => a.x - z.x);
    const R = (q: { r?: number }) => (5 + (q.r ?? 0.3) * 26) * S;
    order.forEach((q, i) => {
      const k = ease(seg(p, (i / order.length) * 0.75, (i / order.length) * 0.75 + 0.2));
      if (k <= 0) return;
      ctx.beginPath();
      ctx.arc(X(q), y(q.y), R(q) * k, 0, Math.PI * 2);
      alpha(ctx, q.highlight ? 0.6 : 0.22);
      ctx.fillStyle = q.highlight ? P.signal : P.ink;
      ctx.fill();
      alpha(ctx, q.highlight ? 1 : 0.45);
      ctx.strokeStyle = q.highlight ? P.signal : P.ink;
      ctx.lineWidth = 1.4 * S;
      ctx.stroke();
    });
    // labels for the largest highlighted points, without collisions
    const placed: number[][] = [];
    alpha(ctx, ease(seg(p, 0.85, 1)));
    ctx.font = `400 ${17 * S}px ${MONO}`;
    ctx.fillStyle = P.ink;
    for (const q of [...pts].filter((z) => z.highlight).sort((a, z) => (z.r ?? 0) - (a.r ?? 0))) {
      const w = ctx.measureText(q.label).width;
      const cx = X(q), cy = y(q.y);
      const right = cx + R(q) + w + 10 * S < x1;
      const lx = right ? cx + R(q) + 6 * S : cx - R(q) - 6 * S - w;
      const box = [lx, cy - 12 * S, lx + w, cy + 8 * S];
      if (placed.some((o) => !(box[2] < o[0] || box[0] > o[2] || box[3] < o[1] || box[1] > o[3]))) continue;
      placed.push(box);
      ctx.fillText(q.label, lx, cy + 5 * S);
      if (placed.length >= 8) break;
    }
    alpha(ctx, 1);
  }

  function waffle(ctx: CanvasRenderingContext2D, f: Extract<Figure, { kind: 'waffle' }>, b: Box, p: number, lt: number) {
    const total = f.parts.reduce((a, x) => a + x.count, 0) || 1;
    const fine = f.parts.some((x) => x.count > 0 && x.count / total < 0.01);
    const N = fine ? 1000 : 100, cols = fine ? 40 : 10, rowsN = fine ? 25 : 10;
    const raw = f.parts.map((x) => (x.count / total) * N);
    const cells = raw.map((r) => (r > 0 && r < 1 ? 1 : Math.floor(r)));
    let left = N - cells.reduce((a, c) => a + c, 0);
    raw.map((r, i) => ({ i, rem: r - Math.floor(r) })).sort((a, z) => z.rem - a.rem).forEach(({ i }) => { if (left > 0 && raw[i] >= 1) { cells[i]++; left--; } });
    if (left < 0) cells[cells.indexOf(Math.max(...cells))] += left;
    const squares = cells.flatMap((c, i) => Array.from({ length: c }, () => i));

    const side = b.w / b.h >= 1.3;
    const legendW = side ? b.w * 0.42 : b.w;
    const gridMaxW = side ? b.w - legendW - 50 * S : b.w;
    const gridMaxH = side ? b.h : b.h * 0.6;
    const cell = Math.min(gridMaxW / cols, gridMaxH / rowsN);
    const gap = fine ? cell * 0.14 : cell * 0.12;
    const gw = cell * cols, gh = cell * rowsN;
    const gx = b.x, gy = b.y + (side ? (b.h - gh) / 2 : 0);
    const shown = Math.floor(ease(p) * N);
    for (let k = 0; k < squares.length; k++) {
      const c = k % cols, r = Math.floor(k / cols);
      const on = k < shown;
      alpha(ctx, on ? 1 : 0.0);
      if (!on) continue;
      ctx.fillStyle = col(f.parts[squares[k]].color);
      ctx.fillRect(gx + c * cell, gy + r * cell, cell - gap, cell - gap);
    }
    alpha(ctx, 1);
    if (fine) {
      alpha(ctx, ease(seg(p, 0.8, 1)));
      ctx.font = `400 ${15 * S}px ${MONO}`;
      ctx.fillStyle = P.dim;
      ctx.fillText('1 SQUARE = 0.1% OF TOKENS', gx, gy + gh + 26 * S);
    }
    // legend
    const lx = side ? b.x + gw + 50 * S : b.x;
    const ly = side ? gy : gy + gh + (fine ? 54 : 34) * S;
    const lh = side ? Math.min(gh / f.parts.length, 96 * S) : Math.min((b.y + b.h - ly) / f.parts.length, 70 * S);
    f.parts.forEach((part, i) => {
      const k = ease(seg(lt, 0.8 + i * 0.25, 1.3 + i * 0.25));
      alpha(ctx, k);
      const y = ly + i * lh;
      ctx.fillStyle = col(part.color);
      ctx.fillRect(lx, y + 6 * S, 22 * S, 22 * S);
      ctx.font = `600 ${Math.min(26 * S, lh * 0.36)}px ${SANS}`;
      ctx.fillStyle = P.ink;
      ctx.fillText(part.label, lx + 38 * S, y + 25 * S);
      const lw = ctx.measureText(part.label).width;
      const share = (part.count / total) * 100;
      ctx.font = `400 ${Math.min(24 * S, lh * 0.34)}px ${MONO}`;
      ctx.fillText(share === 0 ? '0%' : share < 0.05 ? '<0.1%' : share < 10 ? `${share.toFixed(1)}%` : `${share.toFixed(0)}%`, lx + 38 * S + lw + 14 * S, y + 25 * S);
      if (lh > 60 * S) {
        ctx.font = `400 ${15 * S}px ${MONO}`;
        ctx.fillStyle = P.muted;
        ctx.fillText(ellipsize(ctx, `${Math.round(part.count).toLocaleString('en-US')} tokens${part.note ? ' · ' + part.note : ''}`, (side ? legendW : b.w) - 40 * S), lx + 38 * S, y + 52 * S);
      }
    });
    alpha(ctx, 1);
  }

  function draw(ctx: CanvasRenderingContext2D, t: number) {
    ctx.save();
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    GA = 1;
    ctx.globalAlpha = 1;
    ctx.fillStyle = P.paper;
    ctx.fillRect(0, 0, W, H);

    if (t < SC.outro) {
      GA = 1 - ease(seg(t, SC.outro - 0.4, SC.outro));
      header(ctx, t);
      footer(ctx, t);
    }
    const scenes: [number, number, (c: CanvasRenderingContext2D, t: number) => void, boolean, boolean][] = [
      [SC.title, SC.chart, sceneTitle, true, false],
      [SC.chart, SC.obs, sceneChart, false, false],
      [SC.obs, SC.outro, sceneObs, false, false],
      [SC.outro, DURATION, sceneOutro, false, true],
    ];
    for (const [a, z, fn, first, last] of scenes) {
      if (t < a - 0.01 || t > z + 0.01) continue;
      GA = vis(t, a, z, first, last);
      if (GA <= 0) continue;
      ctx.save();
      ctx.translate(0, (1 - ease(seg(t, a, a + 0.5))) * (first ? 0 : 24 * S));
      fn(ctx, t);
      ctx.restore();
    }
    // progress hairline
    GA = 1;
    ctx.globalAlpha = 1;
    ctx.fillStyle = P.signal;
    ctx.fillRect(0, H - 6 * S, W * clamp(t / DURATION), 6 * S);
    ctx.restore();
  }

  return { W, H, duration: DURATION, draw };
}

type Box = { x: number; y: number; w: number; h: number };

/** "−97%" → counts up from 0 to −97 keeping prefix, suffix, decimals and grouping. */
function parseStat(v: string) {
  const m = v.match(/^([^\d−-]*)([−-]?)([\d,]*\.?\d+)(.*)$/);
  if (!m) return { at: () => v };
  const [, pre, sign, digits, post] = m;
  const n = Number(digits.replace(/,/g, ''));
  const dec = (digits.split('.')[1] ?? '').length;
  const group = digits.includes(',');
  return {
    at: (k: number) => {
      if (k >= 1) return v;
      const x = n * k;
      const s = group ? x.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec }) : x.toFixed(dec);
      return `${pre}${sign}${s}${post}`;
    },
  };
}
