import type { Story, Topic } from './types';
import { change, maxDrawdown, daily, valueAt, median, share, STABLE_OR_WRAPPED } from '../lib/stats';
import { b, pct, usd, list, date, oneIn } from '../lib/nlg';

function pearson(xs: number[], ys: number[]) {
  const n = xs.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; syy += (ys[i] - my) ** 2; }
  return sxy / Math.sqrt(sxx * syy);
}

export const correction: Topic = {
  id: 'correction',
  number: '05',
  kicker: 'Stress test',
  question: 'Which Solana tokens survived the last major correction?',
  blurb: 'Finds SOL’s deepest drawdown of the past year, then checks every large Solana token: how hard it fell, and whether it ever came back.',
  data: ['Solana Ecosystem coins by market cap', '365-day daily price history'],
  params: [{ key: 'n', label: 'Universe', options: [{ value: '30', label: 'Top 30 tokens' }, { value: '60', label: 'Top 60 tokens' }, { value: '100', label: 'Top 100 tokens' }], default: '60' }],
  async run(params, ctx): Promise<Story> {
    const N = Number(params.n || 60);
    ctx.log('Finding SOL’s largest drawdown of the past 365 days');
    const solChart = await ctx.cg<any>('/coins/solana/market_chart', { vs_currency: 'usd', days: 365, interval: 'daily' });
    const sol = daily(solChart.prices);
    const dd = maxDrawdown(sol);
    const [P, T] = [dd.peak[0], dd.trough[0]];
    const solNow = sol[sol.length - 1][1];
    const solRecovery = change(dd.trough[1], solNow), solVsPeak = change(dd.peak[1], solNow);

    ctx.log(`SOL fell ${pct(-dd.dd, false)} from ${date(P)} to ${date(T)}. Loading the ${N} largest Solana tokens`);
    const eco: any[] = await ctx.cg('/coins/markets', { vs_currency: 'usd', category: 'solana-ecosystem', order: 'market_cap_desc', per_page: 250, page: 1 });
    const uni = eco.filter((c) => c.id !== 'solana' && !STABLE_OR_WRAPPED.test(c.id) && c.market_cap > 0).slice(0, N);
    ctx.log(`Fetching one year of daily prices for ${uni.length} tokens`);
    const charts = await Promise.all(uni.map((c) => ctx.cg<any>(`/coins/${c.id}/market_chart`, { vs_currency: 'usd', days: 365, interval: 'daily' }).catch(() => null)));

    ctx.log('Measuring each token through the crash and since');
    const rows = uni
      .map((c, i) => {
        const p = daily(charts[i]?.prices ?? []);
        if (!p.length || p[0][0] > P) return null; // did not exist (or no data) before the crash began
        const atP = valueAt(p, P), atT = valueAt(p, T), now = p[p.length - 1][1];
        const hi = Math.max(...p.map((x) => x[1])), lo = Math.min(...p.map((x) => x[1]));
        if (hi / lo < 1.15) return null; // price-stable (stablecoin or yield-bearing dollar): not a risk asset
        return { c, crash: change(atP, atT), recovery: change(atT, now), vsPeak: change(atP, now) };
      })
      .filter((x): x is NonNullable<typeof x> => !!x && Number.isFinite(x.crash) && Number.isFinite(x.vsPeak));
    if (rows.length < 8) throw new Error('Not enough tokens had data across the correction.');

    const survivors = rows.filter((r) => r.vsPeak >= 0).sort((a, z) => z.vsPeak - a.vsPeak);
    const heldBetter = rows.filter((r) => r.crash > dd.dd);
    const beatSol = rows.filter((r) => r.vsPeak > solVsPeak);
    const medCrash = median(rows.map((r) => r.crash));
    const medVsPeak = median(rows.map((r) => r.vsPeak));
    const corr = pearson(rows.map((r) => r.crash), rows.map((r) => r.recovery));
    const deepest = [...rows].sort((a, z) => a.crash - z.crash).slice(0, 3);
    const sym = (c: any) => c.symbol.toUpperCase();
    const days = Math.round((T - P) / 864e5);

    return {
      topic: 'correction',
      params: { n: String(N) },
      generatedAt: Date.now(),
      kicker: 'Stress test',
      headline: survivors.length
        ? `Only ${survivors.length} of ${rows.length} big Solana tokens are back above their pre-crash price`
        : `None of ${rows.length} big Solana tokens has recovered from the last correction`,
      dek: `SOL fell ${b(pct(-dd.dd))} in ${b(days)} days, from ${b(date(P))} to ${b(date(T))}. The median large Solana token fell ${b(pct(-medCrash))} over the same stretch, and is still ${b(pct(Math.abs(medVsPeak)))} ${medVsPeak < 0 ? 'below' : 'above'} where it started.`,
      keyStats: [
        { label: 'SOL drawdown', value: pct(dd.dd, true), tone: 'down' },
        { label: 'Median token, crash', value: pct(medCrash, true), tone: 'down' },
        { label: 'Fully recovered', value: `${survivors.length}/${rows.length}`, tone: 'up' },
        { label: 'SOL since peak', value: pct(solVsPeak, true), tone: solVsPeak >= 0 ? 'up' : 'down' },
      ],
      body: [
        { type: 'p', lead: true, text: `Corrections separate tokens people hold from tokens people trade. The largest drop in SOL over the past year ran from ${b(date(P))} to ${b(date(T))}: ${b(pct(-dd.dd))} in ${b(days)} days. We measured the ${b(rows.length)} largest Solana tokens (excluding stablecoins and wrapped assets) across that same window. The median one fell ${b(pct(-medCrash))}. ${b(heldBetter.length)} fell less than SOL itself, ${oneIn(share(heldBetter.length, rows.length))}.` },
        { type: 'fig', fig: { kind: 'lines', id: 'fig1', title: 'SOL price, past year, with the correction shaded', caption: `The window between SOL’s peak and its subsequent low defines the correction for every token in this story.`, unit: 'usd', series: [{ name: 'SOL', color: 'var(--ink)', points: sol, highlight: true }], band: { from: P, to: T, label: `−${pct(-dd.dd)}` } } },
        { type: 'h', text: 'Who came back' },
        { type: 'p', text: survivors.length ? `Since the low, SOL has ${solRecovery >= 0 ? 'recovered' : 'lost another'} ${b(pct(Math.abs(solRecovery)))} and sits ${b(pct(Math.abs(solVsPeak)))} ${solVsPeak < 0 ? 'below' : 'above'} its pre-crash peak. ${b(survivors.length)} tokens are now above their own price on ${date(P)}: ${list(survivors.slice(0, 4).map((r) => `${b(sym(r.c))} (${pct(r.vsPeak, true)})`), 4)}. ${b(beatSol.length)} have done better than SOL from peak to today.` : `No token in the sample is back above its price on ${date(P)}.` },
        { type: 'fig', fig: { kind: 'scatter', id: 'fig2', title: 'Fall during the correction vs where each token stands now', caption: 'Each dot is a token, sized by market cap. Right = fell less; up = closer to (or above) its pre-crash price. Dots above zero have fully recovered.', x: { label: 'Change during the correction', unit: 'pct' }, y: { label: 'Today vs pre-crash price', unit: 'pct' }, quadrants: { x: dd.dd, y: 0 }, points: rows.map((r) => ({ x: r.crash, y: r.vsPeak, label: sym(r.c), r: Math.sqrt(r.c.market_cap / rows[0].c.market_cap), highlight: r.vsPeak >= 0 })) } },
        { type: 'p', text: `Did the hardest-hit tokens bounce hardest? The correlation between the size of the fall and the rebound since the low is ${b(corr.toFixed(2))}, ${Math.abs(corr) < 0.2 ? 'close to none: how far a token fell said little about how it recovered' : corr < 0 ? 'negative: the tokens that fell furthest tended to rebound more from their lows' : 'positive: the tokens that fell least also rebounded most'}.` },
        { type: 'fig', fig: { kind: 'bars', id: 'fig3', title: 'Today’s price vs pre-crash price, every token', caption: `Change from ${date(P)} to today. SOL for reference: ${pct(solVsPeak, true)}.`, unit: 'pct', signed: true, rows: [...rows].sort((a, z) => z.vsPeak - a.vsPeak).map((r) => ({ label: r.c.name, value: r.vsPeak, note: `${sym(r.c)} · during crash ${pct(r.crash, true)} · ${usd(r.c.market_cap)}`, highlight: r.vsPeak >= 0, image: r.c.image })) } },
        { type: 'pull', value: pct(deepest[0].crash, true), text: `was the deepest fall in the sample, by ${deepest[0].c.name}. ${deepest.slice(1).map((r) => `${sym(r.c)} fell ${pct(r.crash, true)}`).join(', ')}.` },
      ],
      observations: [
        { text: `SOL’s largest drawdown of the year: ${b(pct(dd.dd, true))}, ${date(P)} to ${date(T)}.`, fig: 'fig1' },
        { text: `Median large Solana token during that window: ${b(pct(medCrash, true))}. ${heldBetter.length} of ${rows.length} fell less than SOL.`, fig: 'fig2' },
        { text: `${survivors.length} of ${rows.length} are back above their pre-crash price.`, fig: 'fig3' },
        { text: `Correlation between crash depth and rebound: ${b(corr.toFixed(2))}.`, fig: 'fig2' },
      ],
      method: [
        'Correction window: the largest peak-to-trough fall in SOL’s daily price over the past 365 days (coins/solana/market_chart).',
        `Universe: the largest coins in CoinGecko’s “Solana Ecosystem” category by market cap, excluding SOL, stablecoins, wrapped/bridged assets and liquid staking tokens; the top ${N} are fetched, then tokens without price history before the window, and price-stable tokens (365-day high under 1.15× the low), are dropped.`,
        'Each token: daily price on the peak date, on the trough date and today. “Recovered” means today’s price is at or above the peak-date price.',
        'Correlation is Pearson’s r between the crash return and the trough-to-today return.',
      ],
      caveats: [
        'The window is defined by SOL; individual tokens may have peaked or bottomed on different days.',
        'Today’s largest tokens are survivors by construction, which flatters the result.',
      ],
      sources: [],
      table: {
        title: 'Tokens through the correction',
        columns: [
          { key: 'name', label: 'Token', fmt: 'text' },
          { key: 'symbol', label: 'Symbol', fmt: 'text' },
          { key: 'crash', label: 'During crash', fmt: 'pct', align: 'right' },
          { key: 'recovery', label: 'Since low', fmt: 'pct', align: 'right' },
          { key: 'vsPeak', label: 'vs pre-crash', fmt: 'pct', align: 'right' },
          { key: 'mcap', label: 'Market cap', fmt: 'usd', align: 'right' },
        ],
        rows: rows.map((r) => ({ name: r.c.name, symbol: sym(r.c), crash: r.crash, recovery: r.recovery, vsPeak: r.vsPeak, mcap: r.c.market_cap })),
      },
      share: { value: `${survivors.length}/${rows.length}`, label: 'big Solana tokens are back above their pre-crash price', fig: 'fig3' },
    };
  },
};
