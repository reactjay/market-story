import type { Story, Topic } from './types';
import { median, share, sumSeries, rebase, maxDrawdown, daily, num } from '../lib/stats';
import { b, int, pct, usd, list, oneIn, date, month } from '../lib/nlg';

const quarterOf = (t: number) => {
  const d = new Date(t);
  return `${d.getUTCFullYear()} Q${Math.floor(d.getUTCMonth() / 3) + 1}`;
};

export const memes: Topic = {
  id: 'memes',
  number: '02',
  kicker: 'The meme cycle',
  question: 'The rise and fall of Solana meme coins',
  blurb: 'Where the biggest Solana meme coins peaked, how far they have fallen since, and how the sector did against SOL itself.',
  data: ['Coins in the Solana Meme category with all-time highs', '365-day market cap history'],
  params: [{ key: 'n', label: 'Coins', options: [{ value: '50', label: 'Top 50' }, { value: '100', label: 'Top 100' }, { value: '250', label: 'Top 250' }], default: '100' }],
  async run(params, ctx): Promise<Story> {
    const N = Number(params.n || 100);
    ctx.log(`Loading the top ${N} coins in CoinGecko’s Solana Meme category`);
    const coins: any[] = await ctx.cg('/coins/markets', { vs_currency: 'usd', category: 'solana-meme-coins', order: 'market_cap_desc', per_page: N, page: 1, price_change_percentage: '7d,30d,1y' });
    const list_ = coins.filter((c) => c.market_cap > 0 && c.ath > 0 && c.ath_date);
    if (list_.length < 10) throw new Error('Too few meme coins returned.');

    const top10 = list_.slice(0, 10);
    ctx.log('Building a one-year market cap index from the 10 largest meme coins, plus SOL for comparison');
    const charts = await Promise.all([...top10.map((c) => c.id), 'solana'].map((id) => ctx.cg<any>(`/coins/${id}/market_chart`, { vs_currency: 'usd', days: 365, interval: 'daily' }).catch(() => null)));
    const memeSeries = sumSeries(charts.slice(0, -1).filter(Boolean).map((c: any) => c.market_caps as [number, number][]).filter((s) => s.length > 300));
    const sol = daily(charts[charts.length - 1]?.prices ?? []);
    const memeIdx = rebase(memeSeries);
    const solIdx = rebase(sol.filter(([t]) => t >= (memeSeries[0]?.[0] ?? 0)));
    const memeYear = memeIdx.length ? memeIdx[memeIdx.length - 1][1] - 100 : NaN;
    const solYear = solIdx.length ? solIdx[solIdx.length - 1][1] - 100 : NaN;
    const dd = memeSeries.length ? maxDrawdown(memeSeries) : null;
    const peakT = dd?.peak[0] ?? 0;

    ctx.log('Writing the story');
    const draw = list_.map((c) => c.ath_change_percentage as number);
    const med = median(draw);
    const over90 = share(draw.filter((d) => d <= -90).length, draw.length);
    const within50 = list_.filter((c) => c.ath_change_percentage > -50);
    const quarters = new Map<string, number>();
    for (const c of list_) quarters.set(quarterOf(Date.parse(c.ath_date)), (quarters.get(quarterOf(Date.parse(c.ath_date))) ?? 0) + 1);
    const qRows = [...quarters.entries()].sort((a, z) => a[0].localeCompare(z[0])).map(([label, value]) => ({ label, value }));
    const topQ = [...qRows].sort((a, z) => z.value - a.value)[0];
    const totalCap = list_.reduce((s, c) => s + c.market_cap, 0);
    const y1 = list_.filter((c) => num(c.price_change_percentage_1y_in_currency) > -101);
    const y1Up = y1.filter((c) => c.price_change_percentage_1y_in_currency > 0);

    const bins = [
      { label: 'Within 25%', test: (d: number) => d > -25 },
      { label: '25–50% down', test: (d: number) => d <= -25 && d > -50 },
      { label: '50–75%', test: (d: number) => d <= -50 && d > -75 },
      { label: '75–90%', test: (d: number) => d <= -75 && d > -90 },
      { label: '90–99%', test: (d: number) => d <= -90 && d > -99 },
      { label: '99%+ down', test: (d: number) => d <= -99 },
    ].map((x) => ({ label: x.label, count: draw.filter(x.test).length }));

    return {
      topic: 'memes',
      params: { n: String(N) },
      generatedAt: Date.now(),
      kicker: 'The meme cycle',
      headline: `The median Solana meme coin is ${pct(-med, false, 0)} below its peak`,
      dek: `Across the ${b(list_.length)} largest Solana meme coins, ${b(pct(over90))} have lost more than 90% from their all-time high. Together they are worth ${b(usd(totalCap))} today, and only ${b(within50.length)} ${within50.length === 1 ? 'trades' : 'trade'} within half of ${within50.length === 1 ? 'its' : 'their'} peak.`,
      keyStats: [
        { label: 'Coins analysed', value: int(list_.length) },
        { label: 'Median drawdown', value: pct(med, true, 0), tone: 'down' },
        { label: 'Down 90%+', value: pct(over90) },
        { label: 'Top-10 index, 1y', value: pct(memeYear, true), tone: memeYear >= 0 ? 'up' : 'down' },
      ],
      body: [
        { type: 'p', lead: true, text: `Meme coins are Solana’s loudest sector. Using CoinGecko’s Solana Meme category, we looked at the ${b(list_.length)} largest by market cap and measured each against its own all-time high. The median coin is ${b(pct(-med, false, 0))} below its peak. ${oneIn(over90).replace(/^./, (s) => s.toUpperCase())} ${over90 >= 45 && over90 <= 55 ? 'of them have' : 'have'} lost more than 90%, and only ${b(within50.length)} ${within50.length === 1 ? 'is' : 'are'} within half of their high.` },
        { type: 'fig', fig: { kind: 'histogram', id: 'fig1', title: 'How far below their all-time high Solana meme coins trade', caption: `Number of coins in each drawdown band, top ${list_.length} Solana meme coins by market cap.`, unit: 'count', bins } },
        { type: 'h', text: 'When the peaks happened' },
        { type: 'p', text: `Peaks cluster. ${b(topQ?.value ?? 0)} of the ${list_.length} coins set their all-time high in ${b(topQ?.label ?? 'n/a')}, more than in any other quarter. Most coins in the category have not been back to those prices since.` },
        { type: 'fig', fig: { kind: 'bars', id: 'fig2', title: 'Quarter in which each coin set its all-time high', caption: 'Count of coins by the date of their all-time high price.', unit: 'count', rows: qRows.map((r) => ({ ...r, highlight: r === topQ })) } },
        {
          type: 'fig',
          fig: {
            kind: 'scatter', id: 'fig3', title: 'Peak date against distance from peak', caption: 'Each dot is a coin, sized by today’s market cap. Lower means further below the all-time high.',
            x: { label: 'Date of all-time high', unit: 'date' }, y: { label: 'Below all-time high', unit: 'pct', min: -100, max: 0 },
            points: list_.map((c, i) => ({ x: Date.parse(c.ath_date), y: c.ath_change_percentage, label: c.symbol.toUpperCase(), r: Math.sqrt(c.market_cap / list_[0].market_cap), highlight: i < 5 })),
          },
        },
        { type: 'h', text: 'The sector against SOL' },
        {
          type: 'p',
          text: memeIdx.length
            ? `An index of the ten largest meme coins’ combined market cap ${memeYear >= 0 ? 'gained' : 'lost'} ${b(pct(Math.abs(memeYear)))} over the past year, while SOL ${solYear >= 0 ? 'gained' : 'lost'} ${b(pct(Math.abs(solYear)))}. The index peaked on ${b(date(peakT))} and fell ${b(pct(-(dd?.dd ?? 0)))} from there to its low on ${b(date(dd?.trough[0] ?? 0))}.`
            : 'Not enough history was available to build the one-year index.',
        },
        { type: 'fig', fig: { kind: 'lines', id: 'fig4', title: 'Top-10 Solana meme coins vs SOL, one year', caption: 'Combined market cap of the 10 largest coins in the category, and the SOL price, both rebased to 100 one year ago.', unit: 'index', baseline: 100, series: [{ name: 'Top-10 meme index', color: 'var(--signal)', points: memeIdx, highlight: true }, { name: 'SOL', color: 'var(--ink)', points: solIdx, dashed: true }], marks: dd ? [{ t: peakT, label: 'Index peak' }] : [] } },
        { type: 'pull', value: `${int(y1Up.length)} of ${int(y1.length)}`, text: `meme coins with a full year of history are up over that year.` },
        { type: 'h', text: 'The ten largest today' },
        { type: 'fig', fig: { kind: 'bars', id: 'fig5', title: 'One-year return of the ten largest Solana meme coins', caption: 'Price change over 365 days; coins younger than a year are left blank.', unit: 'pct', signed: true, rows: top10.map((c) => ({ label: c.name, value: num(c.price_change_percentage_1y_in_currency), note: `${usd(c.market_cap)} market cap · ${pct(c.ath_change_percentage, true, 0)} from peak`, image: c.image })).filter((r) => Number.isFinite(r.value)) } },
        { type: 'p', text: `The closest to their highs are ${list(within50.slice(0, 3).map((c) => `${b(c.name)} (${pct(c.ath_change_percentage, true, 0)}, peaked ${month(Date.parse(c.ath_date))})`)) || 'none of them'}.` },
      ],
      observations: [
        { text: `Median Solana meme coin: ${b(pct(med, true, 0))} from its all-time high.`, fig: 'fig1' },
        { text: `${b(pct(over90))} are down more than 90%.`, fig: 'fig1' },
        { text: `${topQ?.label} was the most common quarter for all-time highs (${topQ?.value} coins).`, fig: 'fig2' },
        { text: `Top-10 meme index over one year: ${b(pct(memeYear, true))}, against ${b(pct(solYear, true))} for SOL.`, fig: 'fig4' },
        { text: `${y1Up.length} of ${y1.length} coins with a year of history are up over that year.`, fig: 'fig5' },
      ],
      method: [
        `Universe: the top ${N} coins by market cap in CoinGecko’s “Solana Meme” category (coins/markets), keeping those with a recorded all-time high.`,
        'Drawdown is CoinGecko’s ath_change_percentage: today’s price against the all-time high price.',
        'The index sums the daily market caps of the ten largest coins over 365 days (days where all ten have data) and rebases to 100. SOL uses its daily price. Isolated one-day values more than 2.5× away from the surrounding week are treated as data errors and replaced by that week’s median.',
      ],
      caveats: [
        'Survivorship: coins that died and fell out of the top of the category are not in the sample, so the real picture is worse.',
        'An all-time high set in a brief, thin spike makes a coin look further from its peak than its usual trading range suggests.',
      ],
      sources: [],
      table: {
        title: 'Solana meme coins in the sample',
        columns: [
          { key: 'name', label: 'Coin', fmt: 'text' },
          { key: 'symbol', label: 'Symbol', fmt: 'text' },
          { key: 'mcap', label: 'Market cap', fmt: 'usd', align: 'right' },
          { key: 'ath_date', label: 'All-time high on', fmt: 'date' },
          { key: 'from_ath', label: 'From ATH', fmt: 'pct', align: 'right' },
          { key: 'y1', label: '1y', fmt: 'pct', align: 'right' },
          { key: 'd30', label: '30d', fmt: 'pct', align: 'right' },
          { key: 'vol', label: '24h volume', fmt: 'usd', align: 'right' },
        ],
        rows: list_.map((c) => ({ name: c.name, symbol: c.symbol.toUpperCase(), mcap: c.market_cap, ath_date: Date.parse(c.ath_date), from_ath: c.ath_change_percentage, y1: num(c.price_change_percentage_1y_in_currency), d30: num(c.price_change_percentage_30d_in_currency), vol: c.total_volume })),
      },
      share: { value: pct(med, true, 0), label: 'is how far the median Solana meme coin trades below its all-time high', fig: 'fig1' },
    };
  },
};
