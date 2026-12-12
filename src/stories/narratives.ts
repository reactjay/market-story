import type { Story, Topic, Series } from './types';
import { sumSeries, rebase, change, share, sum, daily, STABLE_OR_WRAPPED, valueAt } from '../lib/stats';
import { b, pct, usd, list, plural, moved } from '../lib/nlg';

const NARRATIVES = [
  { id: 'ai-agents', name: 'AI agents' },
  { id: 'artificial-intelligence', name: 'AI' },
  { id: 'depin', name: 'DePIN' },
  { id: 'real-world-assets-rwa', name: 'Real-world assets' },
  { id: 'decentralized-exchange', name: 'DEXs' },
  { id: 'lending-borrowing', name: 'Lending' },
  { id: 'decentralized-finance-defi', name: 'DeFi' },
  { id: 'meme-token', name: 'Memes' },
  { id: 'gaming', name: 'Gaming' },
  { id: 'payment-solutions', name: 'Payments' },
  { id: 'oracle', name: 'Oracles' },
  { id: 'socialfi', name: 'SocialFi' },
  { id: 'tokenized-stock', name: 'Tokenized stocks' },
];
const PER = 6;
const PALETTE = ['var(--signal)', '#2f5fd0', '#3f8f2a', '#b7791f', '#7a3fd1', '#14857a'];

export const narratives: Topic = {
  id: 'narratives',
  number: '03',
  kicker: 'Narrative rotation',
  question: 'Which Solana narratives attracted the most money?',
  blurb: 'Builds a basket for each sector (AI, DePIN, RWA, DeFi, memes and more) from Solana tokens only, and ranks where capital flowed.',
  data: ['Solana Ecosystem coin list', 'Category membership', 'Daily market cap and volume history'],
  params: [{ key: 'days', label: 'Window', options: [{ value: '7', label: 'Past week' }, { value: '30', label: 'Past month' }, { value: '90', label: 'Past quarter' }], default: '30' }],
  async run(params, ctx): Promise<Story> {
    const days = Number(params.days || 30);
    ctx.log('Loading the 500 largest Solana Ecosystem coins to scope every sector to Solana');
    const eco = (await Promise.all([1, 2].map((page) => ctx.cg<any[]>('/coins/markets', { vs_currency: 'usd', category: 'solana-ecosystem', order: 'market_cap_desc', per_page: 250, page })))).flat();
    const solIds = new Set(eco.filter((c) => !STABLE_OR_WRAPPED.test(c.id) && c.id !== 'solana').map((c) => c.id));

    ctx.log(`Matching ${NARRATIVES.length} sector categories against Solana tokens`);
    const members = await Promise.all(
      NARRATIVES.map(async (nar) => {
        const coins: any[] = await ctx.cg('/coins/markets', { vs_currency: 'usd', category: nar.id, order: 'market_cap_desc', per_page: 250, page: 1 }).catch(() => []);
        return { nar, coins: coins.filter((c) => solIds.has(c.id)).slice(0, PER) };
      }),
    );
    const usable = members.filter((m) => m.coins.length >= 3);
    const ids = [...new Set(usable.flatMap((m) => m.coins.map((c) => c.id)))];
    ctx.log(`Fetching ${days}-day market cap and volume history for ${ids.length} Solana tokens`);
    const hist = new Map<string, any>();
    await Promise.all([...ids, 'solana'].map(async (id) => hist.set(id, await ctx.cg(`/coins/${id}/market_chart`, { vs_currency: 'usd', days: days + 1, interval: 'daily' }).catch(() => null))));

    ctx.log('Computing sector baskets and writing the story');
    const rows = usable
      .map(({ nar, coins }) => {
        // members need history for at least 80% of the window, or the basket would shrink to their short life
        const caps = coins.map((c) => hist.get(c.id)?.market_caps as [number, number][]).filter((s) => s?.length >= Math.max(3, days * 0.8));
        const series = sumSeries(caps);
        if (series.length < 3) return null;
        const first = series[0][1], last = series[series.length - 1][1];
        const vols = coins.map((c) => daily((hist.get(c.id)?.total_volumes ?? []) as [number, number][]));
        const volTotal = sum(vols.map((v) => sum(v.slice(-days).map((p) => p[1]))));
        const lastT = series[series.length - 1][0];
        const wk = change(valueAt(series, lastT - 7 * 864e5), last);
        const prevWk = change(valueAt(series, lastT - 14 * 864e5), valueAt(series, lastT - 7 * 864e5));
        return { nar, coins, series, chg: change(first, last), flow: last - first, cap: last, volTotal, wk, prevWk };
      })
      .filter((x): x is NonNullable<typeof x> => !!x)
      .sort((a, z) => z.chg - a.chg);
    if (rows.length < 4) throw new Error('Not enough sector data returned.');

    const sol = daily(hist.get('solana')?.prices ?? []);
    const solChg = sol.length ? change(sol[0][1], sol[sol.length - 1][1]) : NaN;
    const top = rows[0], bottom = rows[rows.length - 1];
    const beatSol = rows.filter((r) => r.chg > solChg);
    const volAll = sum(rows.map((r) => r.volTotal));
    const byVol = [...rows].sort((a, z) => z.volTotal - a.volTotal);
    const inflow = [...rows].sort((a, z) => z.flow - a.flow)[0];
    const outflow = [...rows].sort((a, z) => a.flow - z.flow)[0];
    const accel = days >= 14 ? rows.filter((r) => Number.isFinite(r.wk) && Number.isFinite(r.prevWk)).sort((a, z) => z.wk - z.prevWk - (a.wk - a.prevWk))[0] : null;
    const span = days === 7 ? 'week' : days === 30 ? 'month' : 'quarter';

    const lineRows = [...rows.slice(0, 3), ...rows.slice(-2)];
    const series: Series[] = [
      ...lineRows.map((r, i) => ({ name: r.nar.name, color: PALETTE[i % PALETTE.length], points: rebase(r.series), highlight: i === 0 })),
      { name: 'SOL', color: 'var(--ink)', points: rebase(sol), dashed: true },
    ];

    return {
      topic: 'narratives',
      params: { days: String(days) },
      generatedAt: Date.now(),
      kicker: 'Narrative rotation',
      headline: top.chg > 0 ? `${top.nar.name} led Solana’s sectors this ${span}, up ${pct(top.chg)}` : `Every Solana sector lost value this ${span}; ${top.nar.name} held up best`,
      dek: `Across ${b(rows.length)} sector baskets built from Solana tokens only, ${b(beatSol.length)} beat SOL’s ${b(pct(solChg, true))}. ${b(bottom.nar.name)} was the weakest at ${b(pct(bottom.chg, true))}, and ${b(byVol[0].nar.name)} drew the most trading volume.`,
      keyStats: [
        { label: 'Sectors tracked', value: String(rows.length) },
        { label: `Best · ${top.nar.name}`, value: pct(top.chg, true), tone: top.chg >= 0 ? 'up' : 'down' },
        { label: `Worst · ${bottom.nar.name}`, value: pct(bottom.chg, true), tone: bottom.chg >= 0 ? 'up' : 'down' },
        { label: 'SOL', value: pct(solChg, true), tone: solChg >= 0 ? 'up' : 'down' },
      ],
      body: [
        { type: 'p', lead: true, text: `Crypto money moves in narratives. To see where it went on Solana, we built a basket for each sector from the ${b(PER)} largest Solana tokens in its CoinGecko category, ${b(rows.length)} baskets in all, and tracked their combined market cap over the past ${span}. ${b(top.nar.name)} ${moved(top.chg)}, led by ${list(top.coins.slice(0, 3).map((c) => c.symbol.toUpperCase()))}. SOL itself ${moved(solChg)}, so ${beatSol.length ? `${list(beatSol.map((r) => b(r.nar.name)), 4)} ${beatSol.length === 1 ? 'was the only sector to' : 'were the sectors to'} outperform the chain’s own token` : 'no sector beat simply holding SOL'}.` },
        { type: 'fig', fig: { kind: 'bars', id: 'fig1', title: `Change in combined market cap, past ${days} days`, caption: `Top ${PER} Solana tokens by market cap in each CoinGecko category. SOL for reference: ${pct(solChg, true)}.`, unit: 'pct', signed: true, rows: rows.map((r) => ({ label: r.nar.name, value: r.chg, note: `${usd(r.cap)} · ${list(r.coins.slice(0, 3).map((c) => c.symbol.toUpperCase()))}`, highlight: r === top })) } },
        {
          type: 'compare', title: 'Where the dollars went',
          items: [
            { label: 'Biggest inflow', value: `${inflow.nar.name}`, sub: `${inflow.flow >= 0 ? '+' : ''}${usd(inflow.flow)} market cap`, tone: inflow.flow >= 0 ? 'up' : 'down' },
            { label: 'Biggest outflow', value: `${outflow.nar.name}`, sub: `${usd(outflow.flow)} market cap`, tone: outflow.flow >= 0 ? 'up' : 'down' },
            { label: 'Most traded', value: byVol[0].nar.name, sub: `${usd(byVol[0].volTotal)} volume · ${pct(share(byVol[0].volTotal, volAll))} of total` },
          ],
        },
        { type: 'h', text: 'The paths, day by day' },
        { type: 'p', text: `Rebasing each basket to 100 at the start of the window shows when the moves happened. The chart shows the three strongest sectors, the two weakest and SOL.` },
        { type: 'fig', fig: { kind: 'lines', id: 'fig2', title: `Sector baskets rebased to 100, past ${days} days`, caption: 'Combined daily market cap of each basket. SOL price shown dashed.', unit: 'index', baseline: 100, series } },
        { type: 'h', text: 'Where the trading happened' },
        { type: 'p', text: `Price is only half of attention. By volume, ${b(byVol[0].nar.name)} took ${b(pct(share(byVol[0].volTotal, volAll)))} of all trading across the baskets, followed by ${list(byVol.slice(1, 3).map((r) => `${b(r.nar.name)} (${pct(share(r.volTotal, volAll))})`))}.` },
        { type: 'fig', fig: { kind: 'bars', id: 'fig3', title: `Share of trading volume across sectors, past ${days} days`, caption: 'Sum of daily volume of each basket’s tokens, as a share of all baskets.', unit: 'pct', rows: byVol.map((r) => ({ label: r.nar.name, value: share(r.volTotal, volAll), note: usd(r.volTotal) })) } },
        ...(accel
          ? [{ type: 'p' as const, text: `Momentum is shifting fastest toward ${b(accel.nar.name)}: its basket ${moved(accel.wk)} over the last seven days after ${accel.prevWk >= 0 ? 'gaining' : 'losing'} ${b(pct(Math.abs(accel.prevWk)))} the week before.` }]
          : []),
      ],
      observations: [
        { text: `${top.nar.name} was the strongest Solana sector over ${days} days (${b(pct(top.chg, true))}); ${bottom.nar.name} the weakest (${b(pct(bottom.chg, true))}).`, fig: 'fig1' },
        { text: `${plural(beatSol.length, 'sector')} beat SOL (${pct(solChg, true)}).`, fig: 'fig1' },
        { text: `${byVol[0].nar.name} took ${b(pct(share(byVol[0].volTotal, volAll)))} of trading volume across the baskets.`, fig: 'fig3' },
        { text: `Largest change in combined market cap: ${inflow.nar.name}, ${inflow.flow >= 0 ? '+' : ''}${usd(inflow.flow)}.` },
        ...(accel ? [{ text: `${accel.nar.name} has the strongest week-on-week acceleration (${pct(accel.prevWk, true)} → ${pct(accel.wk, true)}).` }] : []),
      ],
      method: [
        'Solana scope: the 500 largest coins in CoinGecko’s “Solana Ecosystem” category, minus stablecoins, wrapped/bridged assets and liquid staking tokens (they track other assets).',
        `Baskets: for each sector category we kept members that are in the Solana set and took the ${PER} largest by market cap. Sectors with fewer than 3 Solana tokens are left out.`,
        `History: daily market cap and volume from coins/{id}/market_chart for the past ${days} days. A basket’s value is the sum of its members’ market caps on days where all of them have data.`,
        'Week-on-week momentum compares the last 7 days’ change with the 7 days before.',
      ],
      caveats: [
        'A token can belong to several categories (a DEX token is also DeFi), so baskets overlap.',
        'Market cap moves with price and with supply changes such as unlocks.',
        'Baskets are top-heavy: one large token can drive a sector.',
      ],
      sources: [],
      table: {
        title: 'Sector baskets',
        columns: [
          { key: 'sector', label: 'Sector', fmt: 'text' },
          { key: 'chg', label: `${days}d change`, fmt: 'pct', align: 'right' },
          { key: 'cap', label: 'Market cap now', fmt: 'usd', align: 'right' },
          { key: 'flow', label: 'Δ market cap', fmt: 'usd', align: 'right' },
          { key: 'vol', label: `${days}d volume`, fmt: 'usd', align: 'right' },
          { key: 'wk', label: 'Last 7d', fmt: 'pct', align: 'right' },
          { key: 'members', label: 'Basket', fmt: 'text' },
        ],
        rows: rows.map((r) => ({ sector: r.nar.name, chg: r.chg, cap: r.cap, flow: r.flow, vol: r.volTotal, wk: r.wk, members: r.coins.map((c) => c.symbol.toUpperCase()).join(', ') })),
      },
      share: { value: pct(top.chg, true), label: `${top.nar.name}, the strongest Solana sector of the past ${span}`, fig: 'fig1' },
    };
  },
};
