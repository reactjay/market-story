import type { Story, Topic, Series } from './types';
import { change, share, median, num, rebase, sum } from '../lib/stats';
import { b, pct, usd, oneIn } from '../lib/nlg';

const BENCH = 'sp500-xstock';
const NASDAQ = 'nasdaq-xstock';

/** True when NYSE/Nasdaq regular session is open (Mon–Fri 13:30–20:00 UTC in summer, 14:30–21:00 in winter; holidays ignored). */
function marketOpen(t: number): boolean {
  const d = new Date(t);
  const day = d.getUTCDay();
  if (day === 0 || day === 6) return false;
  // US daylight saving: second Sunday of March to first Sunday of November
  const y = d.getUTCFullYear();
  const secondSunMar = Date.UTC(y, 2, 8 + ((7 - new Date(Date.UTC(y, 2, 8)).getUTCDay()) % 7), 7);
  const firstSunNov = Date.UTC(y, 10, 1 + ((7 - new Date(Date.UTC(y, 10, 1)).getUTCDay()) % 7), 6);
  const dst = t >= secondSunMar && t < firstSunNov;
  const mins = d.getUTCHours() * 60 + d.getUTCMinutes();
  const open = dst ? 13 * 60 + 30 : 14 * 60 + 30;
  return mins >= open && mins < open + 390;
}

function offHoursShare(prices: [number, number][]) {
  let off = 0, all = 0, offTime = 0;
  for (let i = 1; i < prices.length; i++) {
    const m = Math.abs(Math.log(prices[i][1] / prices[i - 1][1]));
    if (!Number.isFinite(m)) continue;
    all += m;
    const closed = !marketOpen(prices[i][0]);
    if (closed) { off += m; offTime++; }
  }
  return { move: share(off, all), time: share(offTime, prices.length - 1) };
}

export const stocks: Topic = {
  id: 'stocks',
  number: '04',
  kicker: 'Tokenized equities',
  question: 'How are tokenized stocks on Solana performing against traditional markets?',
  blurb: 'Pits each xStock against the tokenized S&P 500, measures how much they move while Wall Street sleeps, and how much of their trading lives on Solana DEXs.',
  data: ['xStocks category market data', '30-day hourly price history', 'Solana mint addresses and onchain liquidity'],
  params: [{ key: 'n', label: 'Stocks', options: [{ value: '8', label: '8 most traded' }, { value: '12', label: '12 most traded' }, { value: '16', label: '16 most traded' }], default: '12' }],
  async run(params, ctx): Promise<Story> {
    const N = Number(params.n || 12);
    ctx.log('Loading tokenized stocks from CoinGecko’s xStocks category (Backed Finance, issued on Solana)');
    const all: any[] = await ctx.cg('/coins/markets', { vs_currency: 'usd', category: 'xstocks-ecosystem', order: 'volume_desc', per_page: 100, page: 1, price_change_percentage: '7d,30d,1y' });
    const bench = all.find((c) => c.id === BENCH);
    const nasdaq = all.find((c) => c.id === NASDAQ);
    const picks = all.filter((c) => c.id !== BENCH && c.id !== NASDAQ && c.total_volume > 0 && c.current_price > 0).slice(0, N);
    if (!bench || picks.length < 4) throw new Error('Tokenized stock data was not available.');

    ctx.log(`Fetching 30 days of hourly prices for ${picks.length} stocks, the S&P 500 and Nasdaq-100 tokens and SOL`);
    const ids = [...picks.map((c) => c.id), BENCH, ...(nasdaq ? [NASDAQ] : []), 'solana'];
    const hist = new Map<string, [number, number][]>();
    await Promise.all(ids.map(async (id) => hist.set(id, ((await ctx.cg<any>(`/coins/${id}/market_chart`, { vs_currency: 'usd', days: 30 }).catch(() => null))?.prices ?? []) as [number, number][])));

    ctx.log('Looking up each stock’s Solana mint and its onchain DEX liquidity');
    const details = await Promise.all(picks.map((c) => ctx.cg<any>(`/coins/${c.id}`, { localization: 'false', tickers: 'false', market_data: 'false', community_data: 'false', developer_data: 'false' }).catch(() => null)));
    const mints = new Map<string, string>();
    details.forEach((d, i) => { const m = d?.platforms?.solana || d?.detail_platforms?.solana?.contract_address; if (m) mints.set(picks[i].id, m); });
    const onchain = new Map<string, { liq: number; vol: number }>();
    if (mints.size) {
      const r = await ctx.cg<any>(`/onchain/networks/solana/tokens/multi/${[...mints.values()].join(',')}`).catch(() => ({ data: [] }));
      const byMint = new Map((r.data ?? []).map((t: any) => [t.attributes.address, t.attributes]));
      for (const [id, m] of mints) { const a: any = byMint.get(m); if (a) onchain.set(id, { liq: num(a.total_reserve_in_usd) || 0, vol: num(a.volume_usd?.h24) || 0 }); }
    }

    ctx.log('Comparing returns and measuring off-hours movement');
    const ret = (id: string) => { const p = hist.get(id) ?? []; return p.length > 10 ? change(p[0][1], p[p.length - 1][1]) : NaN; };
    const benchRet = ret(BENCH), nasdaqRet = nasdaq ? ret(NASDAQ) : NaN, solRet = ret('solana');
    const rows = picks.map((c) => ({ c, r: ret(c.id), off: offHoursShare(hist.get(c.id) ?? []), on: onchain.get(c.id) })).filter((x) => Number.isFinite(x.r));
    const beat = rows.filter((x) => x.r > benchRet);
    const benchOff = offHoursShare(hist.get(BENCH) ?? []);
    const medOff = median(rows.map((x) => x.off.move));
    const medTime = median(rows.map((x) => x.off.time));
    // how much more an in-session hour moves prices than an off-hours hour
    const intensity = ((100 - medOff) / (100 - medTime)) / (medOff / medTime);
    const best = [...rows].sort((a, z) => z.r - a.r)[0], worst = [...rows].sort((a, z) => a.r - z.r)[0];
    const totVol = sum(rows.map((x) => x.c.total_volume));
    const solVol = sum(rows.map((x) => x.on?.vol ?? 0));
    const solLiq = sum(rows.map((x) => x.on?.liq ?? 0));
    const sym = (c: any) => c.symbol.replace(/x$/i, '').toUpperCase();

    const topLines = [...rows].sort((a, z) => z.c.total_volume - a.c.total_volume).slice(0, 3);
    const start = (hist.get(BENCH) ?? [])[0]?.[0] ?? 0;
    const align = (id: string) => (hist.get(id) ?? []).filter(([t]) => t >= start);
    const series: Series[] = [
      { name: 'S&P 500 (SPYx)', color: 'var(--ink)', points: rebase(align(BENCH)), highlight: true },
      ...(nasdaq ? [{ name: 'Nasdaq-100 (QQQx)', color: 'var(--muted)', points: rebase(align(NASDAQ)), dashed: true }] : []),
      ...topLines.map((x, i) => ({ name: x.c.name.replace(/ xStock$/i, ''), color: ['var(--signal)', '#2f5fd0', '#3f8f2a'][i], points: rebase(align(x.c.id)) })),
      { name: 'SOL', color: '#b7791f', points: rebase(align('solana')), dashed: true },
    ];
    const lastDay = (hist.get(BENCH) ?? []).slice(-1)[0]?.[0] ?? Date.now();

    return {
      topic: 'stocks',
      params: { n: String(N) },
      generatedAt: Date.now(),
      kicker: 'Tokenized equities',
      headline: `${beat.length} of ${rows.length} tokenized stocks on Solana beat the S&P 500 this month`,
      dek: `The tokenized S&P 500 (SPYx) ${benchRet >= 0 ? 'gained' : 'lost'} ${b(pct(Math.abs(benchRet)))} over 30 days. ${b(best.c.name.replace(/ xStock$/i, ''))} led at ${b(pct(best.r, true))}. And because these tokens trade around the clock, ${b(pct(medOff))} of the typical stock’s price movement happened while Wall Street was closed.`,
      keyStats: [
        { label: 'S&P 500 · 30d', value: pct(benchRet, true), tone: benchRet >= 0 ? 'up' : 'down' },
        { label: 'Beat the index', value: `${beat.length}/${rows.length}` },
        { label: 'Moved off-hours', value: pct(medOff) },
        { label: 'Solana DEX liquidity', value: usd(solLiq) },
      ],
      body: [
        { type: 'p', lead: true, text: `Tokenized stocks let anyone hold Nvidia or Tesla as a Solana token. Do they behave like the real thing? We took the ${b(rows.length)} most traded xStocks and compared each with SPYx, the tokenized S&P 500, over the past 30 days. ${b(beat.length)} beat the index, ${oneIn(share(beat.length, rows.length))} of the group. The best was ${b(best.c.name.replace(/ xStock$/i, ''))} at ${b(pct(best.r, true))}; the worst ${b(worst.c.name.replace(/ xStock$/i, ''))} at ${b(pct(worst.r, true))}.${nasdaq ? ` The Nasdaq-100 token (QQQx) ${nasdaqRet >= 0 ? 'gained' : 'lost'} ${b(pct(Math.abs(nasdaqRet)))}.` : ''}` },
        { type: 'fig', fig: { kind: 'bars', id: 'fig1', title: '30-day return of the most traded tokenized stocks', caption: `S&P 500 token (SPYx) for reference: ${pct(benchRet, true)}. Stocks that beat it are highlighted.`, unit: 'pct', signed: true, rows: [...rows].sort((a, z) => z.r - a.r).map((x) => ({ label: x.c.name.replace(/ xStock$/i, ''), value: x.r, note: `${sym(x.c)} · ${usd(x.c.total_volume)} 24h volume`, highlight: x.r > benchRet, image: x.c.image })) } },
        { type: 'fig', fig: { kind: 'lines', id: 'fig2', title: 'Tokenized index, top stocks and SOL, rebased to 100', caption: 'Hourly prices over 30 days. SPYx and QQQx track the S&P 500 and Nasdaq-100.', unit: 'index', baseline: 100, series } },
        { type: 'h', text: 'The market that never closes' },
        { type: 'p', text: `Wall Street is open about ${b(pct(100 - benchOff.time, false, 0))} of the hours in a week. Tokenized stocks trade in all of them. Adding up each stock’s hourly price moves, the typical xStock made ${b(pct(medOff))} of its total movement while the US market was closed. Per hour, though, the session still dominates: an hour of regular trading moved prices about ${b(intensity.toFixed(1) + '×')} as much as an hour when the exchange was shut. The tokenized S&P 500 made ${b(pct(benchOff.move))} of its movement off-hours.` },
        { type: 'fig', fig: { kind: 'bars', id: 'fig3', title: 'Share of price movement that happened while the US market was closed', caption: `Sum of absolute hourly log returns outside regular NYSE hours (weekends included), as a share of the total. Off-hours are ${pct(benchOff.time, false, 0)} of all hours.`, unit: 'pct', rows: [...rows].sort((a, z) => z.off.move - a.off.move).map((x) => ({ label: sym(x.c), value: x.off.move })) } },
        { type: 'h', text: 'How much of it trades on Solana' },
        { type: 'p', text: solLiq > 0 ? `Onchain, these ${rows.length} tokens hold ${b(usd(solLiq))} of liquidity across Solana DEX pools and traded ${b(usd(solVol))} there in the last 24 hours, ${b(pct(share(solVol, totVol)))} of their ${b(usd(totVol))} total volume across all venues CoinGecko tracks. ${(() => { const top = [...rows].filter((x) => x.on).sort((a, z) => (z.on!.liq) - (a.on!.liq))[0]; return top ? `The deepest onchain market is ${b(sym(top.c))} with ${b(usd(top.on!.liq))}.` : ''; })()}` : 'Onchain liquidity data was not available for these tokens.' },
        ...(solLiq > 0 ? [{ type: 'fig' as const, fig: { kind: 'bars' as const, id: 'fig4', title: 'Liquidity on Solana DEXs, by tokenized stock', caption: 'Total reserve across each token’s Solana pools.', unit: 'usd' as const, rows: rows.filter((x) => x.on).sort((a, z) => z.on!.liq - a.on!.liq).map((x) => ({ label: sym(x.c), value: x.on!.liq, note: `${usd(x.on!.vol)} DEX volume 24h` })) } }] : []),
        { type: 'pull', value: pct(solRet, true), text: `was SOL’s move over the same 30 days, against ${pct(benchRet, true)} for the tokenized S&P 500.` },
      ],
      observations: [
        { text: `${beat.length} of ${rows.length} most-traded xStocks beat the tokenized S&P 500 (${pct(benchRet, true)}) over 30 days.`, fig: 'fig1' },
        { text: `${best.c.name.replace(/ xStock$/i, '')} was the best performer (${b(pct(best.r, true))}); ${worst.c.name.replace(/ xStock$/i, '')} the worst (${b(pct(worst.r, true))}).`, fig: 'fig1' },
        { text: `The median xStock made ${b(pct(medOff))} of its price movement outside US market hours, but an in-session hour moves prices ${b(intensity.toFixed(1) + '×')} as much as a closed hour.`, fig: 'fig3' },
        ...(solLiq > 0 ? [{ text: `${b(pct(share(solVol, totVol)))} of these tokens’ 24h volume happened on Solana DEXs.`, fig: 'fig4' }] : []),
      ],
      method: [
        `Universe: the ${N} most traded coins in CoinGecko’s “BackedFi xStocks Ecosystem” category by 24h volume, excluding the index trackers SPYx and QQQx, which serve as benchmarks.`,
        'Returns: first to last hourly price from coins/{id}/market_chart over 30 days.',
        'Off-hours movement: each hour’s absolute log return is assigned to “open” if it ends inside the regular NYSE session (09:30–16:00 New York time, Monday to Friday, adjusted for daylight saving) and “closed” otherwise. Holidays are not excluded.',
        'Onchain: each stock’s Solana mint comes from coins/{id} platforms; liquidity and DEX volume from onchain tokens/multi.',
      ],
      caveats: [
        'Tokenized stocks can trade at a premium or discount to the underlying share, especially off-hours. SPYx is used as the S&P 500 benchmark, not the index itself.',
        'Total volume includes centralized exchanges, so the Solana share of volume is a lower bound for onchain activity elsewhere.',
        `Data through ${new Date(lastDay).toUTCString().slice(0, 22)} UTC.`,
      ],
      sources: [],
      table: {
        title: 'Tokenized stocks in the sample',
        columns: [
          { key: 'name', label: 'Stock', fmt: 'text' },
          { key: 'symbol', label: 'Token', fmt: 'text' },
          { key: 'r30', label: '30d', fmt: 'pct', align: 'right' },
          { key: 'vs', label: 'vs SPYx', fmt: 'pct', align: 'right' },
          { key: 'off', label: 'Off-hours move', fmt: 'pct', align: 'right' },
          { key: 'vol', label: '24h volume', fmt: 'usd', align: 'right' },
          { key: 'liq', label: 'Solana liquidity', fmt: 'usd', align: 'right' },
          { key: 'mint', label: 'Solana mint', fmt: 'text' },
        ],
        rows: rows.map((x) => ({ name: x.c.name, symbol: x.c.symbol.toUpperCase(), r30: x.r, vs: x.r - benchRet, off: x.off.move, vol: x.c.total_volume, liq: x.on?.liq ?? null, mint: mints.get(x.c.id) ?? '' })),
      },
      share: { value: `${beat.length}/${rows.length}`, label: 'tokenized stocks on Solana beat the S&P 500 token this month', fig: 'fig1' },
    };
  },
};
