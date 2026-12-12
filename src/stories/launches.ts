import type { Story, Topic, BarRow, Series } from './types';
import { num, median, share, quantile, logBins } from '../lib/stats';
import { b, int, oneIn, pct, usd, list, plural } from '../lib/nlg';

const LAUNCHPADS = [
  { id: 'pump-fun', name: 'Pump.fun' },
  { id: 'raydium-launchlab', name: 'Raydium LaunchLab' },
  { id: 'letsbonk-fun', name: 'LetsBonk.fun' },
  { id: 'meteora-dbc', name: 'Meteora DBC' },
  { id: 'bags-fm', name: 'Bags' },
  { id: 'moonshot', name: 'Moonshot' },
  { id: 'boop-fun', name: 'Boop' },
  { id: 'heaven', name: 'Heaven' },
];

// Mutually exclusive outcome buckets, judged on token-level data (all pools of the token).
const STATUS = [
  { key: 'thriving', label: 'Thriving', note: 'liquidity ≥ $100K and 24h volume ≥ $10K', color: 'var(--signal)' },
  { key: 'alive', label: 'Alive', note: 'liquidity ≥ $10K and 24h volume ≥ $1K', color: 'var(--ink)' },
  { key: 'thin', label: 'Barely trading', note: '24h volume between $100 and the bars above', color: 'var(--muted)' },
  { key: 'dead', label: 'Dead', note: 'still listed, under $100 traded in the last 24h', color: 'var(--rule-strong)' },
  { key: 'gone', label: 'Gone', note: 'no longer listed: CoinGecko drops pools that stop trading', color: 'var(--rule)' },
] as const;
type StatusKey = (typeof STATUS)[number]['key'];

type Tok = { addr: string; name: string; symbol: string; launchpad: string; created: number; liq: number; vol: number; fdv: number; graduated: boolean; status: StatusKey; image?: string };

function classify(liq: number, vol: number): StatusKey {
  if (liq >= 100_000 && vol >= 10_000) return 'thriving';
  if (liq >= 10_000 && vol >= 1_000) return 'alive';
  if (vol >= 100) return 'thin';
  return 'dead';
}

type Ctx = Parameters<Topic['run']>[1];
const PAGE = 20;
const mf = (ctx: Ctx, lp: string, h: number, page: number) =>
  ctx.cg<any>('/onchain/pools/megafilter', { networks: 'solana', dexes: lp, pool_created_hour_min: h, pool_created_hour_max: h + 1, sort: 'pool_created_at_desc', page })
    .then((r) => (r.data ?? []) as any[])
    .catch(() => [] as any[]);

/** Exact number of pools CoinGecko still lists for a launchpad in one creation hour (binary search over pages). */
async function countListed(ctx: Ctx, lp: string, h: number): Promise<{ n: number; last: number }> {
  const first = await mf(ctx, lp, h, 1);
  if (first.length < PAGE) return { n: first.length, last: 1 };
  let lo = 1, hi = 2;
  while (hi <= 256) {
    const r = await mf(ctx, lp, h, hi);
    if (r.length < PAGE) { if (r.length > 0) return { n: (hi - 1) * PAGE + r.length, last: hi }; break; }
    lo = hi; hi *= 2;
  }
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    const r = await mf(ctx, lp, h, mid);
    if (r.length === PAGE) lo = mid;
    else if (r.length > 0) return { n: (mid - 1) * PAGE + r.length, last: mid };
    else hi = mid;
  }
  return { n: lo * PAGE, last: lo };
}

type Seen = Map<string, { lp: string; created: number }>;
/** Listed count for one launchpad-hour plus the tokens of up to `pages` evenly spread pages of it. */
async function censusHour(ctx: Ctx, lp: string, h: number, pages: number) {
  const { n, last } = await countListed(ctx, lp, h);
  const picks = n === 0 ? [] : last <= pages ? Array.from({ length: last }, (_, i) => i + 1) : Array.from({ length: pages }, (_, i) => 1 + Math.round((i * (last - 1)) / (pages - 1)));
  const rows = (await Promise.all(picks.map((p) => mf(ctx, lp, h, p)))).flat();
  const seen: Seen = new Map();
  for (const p of rows) seen.set(String(p.relationships.base_token.data.id).replace(/^solana_/, ''), { lp, created: Date.parse(p.attributes.pool_created_at) });
  return { lp, h, listed: n, seen };
}

async function enrich(ctx: Ctx, seen: Seen): Promise<Tok[]> {
  const addrs = [...seen.keys()];
  const chunks: string[][] = [];
  for (let i = 0; i < addrs.length; i += 30) chunks.push(addrs.slice(i, i + 30));
  const res = await Promise.all(chunks.map((c) => ctx.cg<any>(`/onchain/networks/solana/tokens/multi/${c.join(',')}`).catch(() => ({ data: [] }))));
  const out: Tok[] = [];
  for (const t of res.flatMap((r) => r.data ?? [])) {
    const a = t.attributes;
    const meta = seen.get(a.address);
    if (!meta) continue;
    const liq = num(a.total_reserve_in_usd) || 0;
    const vol = num(a.volume_usd?.h24) || 0;
    out.push({
      addr: a.address, name: a.name, symbol: a.symbol, launchpad: meta.lp, created: meta.created,
      liq, vol, fdv: num(a.fdv_usd) || num(a.market_cap_usd) || 0,
      graduated: !!a.launchpad_details?.completed, status: classify(liq, vol),
      image: a.image_url && a.image_url !== 'missing.png' ? a.image_url : undefined,
    });
  }
  return out;
}

const OFFSETS = [4, 16]; // the same two hours of the day at every age, so time-of-day does not bias comparisons
type Cohort = { age: number; launches: number; listed: number; counts: Record<StatusKey, number>; grad: number; toks: Tok[]; byPad: Map<string, { launches: number; listed: number; counts: Record<StatusKey, number>; grad: number }> };

/**
 * Estimates outcomes for every launch in the sampled hours. Tokens CoinGecko no longer lists are counted as gone.
 * `baseline` is launches per launchpad-hour measured on recent hours, when nothing has been dropped from the index yet.
 */
async function cohort(ctx: Ctx, pads: typeof LAUNCHPADS, age: number, baseline: Map<string, number> | null, pages: number): Promise<Cohort> {
  const hours = await Promise.all(pads.flatMap((lp) => OFFSETS.map((o) => censusHour(ctx, lp.id, age * 24 + o, pages))));
  const allSeen: Seen = new Map();
  for (const hr of hours) for (const [k, v] of hr.seen) allSeen.set(k, v);
  const toks = await enrich(ctx, allSeen);
  const byPad = new Map<string, { launches: number; listed: number; counts: Record<StatusKey, number>; grad: number }>();
  const zero = () => ({ thriving: 0, alive: 0, thin: 0, dead: 0, gone: 0 } as Record<StatusKey, number>);
  for (const lp of pads) {
    const hrs = hours.filter((x) => x.lp === lp.id);
    const listed = hrs.reduce((s, x) => s + x.listed, 0);
    const launches = Math.max(listed, (baseline?.get(lp.id) ?? 0) * OFFSETS.length);
    const sample = toks.filter((t) => t.launchpad === lp.id);
    const c = zero();
    if (sample.length) for (const k of ['thriving', 'alive', 'thin', 'dead'] as StatusKey[]) c[k] = (sample.filter((t) => t.status === k).length / sample.length) * listed;
    c.gone = launches - listed;
    const grad = sample.length ? (sample.filter((t) => t.graduated).length / sample.length) * listed : 0;
    byPad.set(lp.id, { launches, listed, counts: c, grad });
  }
  const counts = zero();
  let launches = 0, listed = 0, grad = 0;
  for (const v of byPad.values()) { launches += v.launches; listed += v.listed; grad += v.grad; for (const k in counts) counts[k as StatusKey] += v.counts[k as StatusKey]; }
  return { age, launches, listed, counts, grad, toks, byPad };
}

export const launches: Topic = {
  id: 'launches',
  number: '01',
  kicker: 'Launchpad survival study',
  question: 'How did Solana tokens perform after launch?',
  blurb: 'Samples every major Solana launchpad, follows each token to today and counts how many still have real liquidity and trading.',
  data: ['Onchain megafilter (pools by creation time and launchpad)', 'Token data across all pools, with graduation status'],
  params: [
    { key: 'age', label: 'Launched', options: [{ value: '1', label: '1 day ago' }, { value: '7', label: '7 days ago' }, { value: '30', label: '30 days ago' }], default: '7' },
  ],
  async run(params, ctx): Promise<Story> {
    const age = Number(params.age || 7);
    ctx.log('Measuring how many tokens each launchpad launches per hour, from hours where CoinGecko still lists every pool');
    const fresh = await cohort(ctx, LAUNCHPADS, 1, null, 4);
    const activePads = LAUNCHPADS.filter((lp) => (fresh.byPad.get(lp.id)?.listed ?? 0) > 0);
    const baseline = new Map(activePads.map((lp) => [lp.id, fresh.byPad.get(lp.id)!.listed / OFFSETS.length]));
    ctx.log(`${Math.round(fresh.listed / OFFSETS.length).toLocaleString('en-US')} launches an hour across ${activePads.length} active launchpads. Counting what is left of launches from ${age} day${age > 1 ? 's' : ''} ago`);
    const main = age === 1 ? fresh : await cohort(ctx, activePads, age, baseline, 6);
    if (main.launches < 20) throw new Error('Not enough launches found for this window. Try another age.');

    ctx.log('Building the survival curve at 1, 3, 7, 14 and 30 days');
    const ages = [1, 3, 7, 14, 30];
    const cohorts = await Promise.all(ages.map((d) => (d === 1 ? fresh : d === age ? main : cohort(ctx, activePads, d, baseline, 3))));
    const curve = cohorts.map((c) => ({ d: c.age, n: c.launches, listed: share(c.listed, c.launches), trading: share(c.counts.thriving + c.counts.alive + c.counts.thin, c.launches), alive: share(c.counts.thriving + c.counts.alive, c.launches) }));
    const toks = main.toks;
    ctx.log('Writing the story');
    const n = main.launches;
    const count = (k: StatusKey) => main.counts[k];
    const aliveN = count('thriving') + count('alive');
    const aliveShare = share(aliveN, n);
    const deadShare = share(count('dead') + count('gone'), n);
    const goneShare = share(count('gone'), n);
    const gradShare = share(main.grad, n);
    const medFdv = median(toks.map((t) => t.fdv).filter((v) => v > 0));
    const p90Fdv = quantile(toks.map((t) => t.fdv).filter((v) => v > 0), 0.9);

    const byPad = activePads
      .map((lp) => {
        const x = main.byPad.get(lp.id)!;
        const c = x.counts;
        return { lp, n: x.launches, alive: share(c.thriving + c.alive, x.launches), trading: share(c.thriving + c.alive + c.thin, x.launches), grad: share(x.grad, x.launches), dead: share(c.dead + c.gone, x.launches), gone: share(c.gone, x.launches) };
      })
      .filter((x) => x.n >= 5)
      .sort((a, z) => z.trading - a.trading || z.grad - a.grad);
    const big = byPad.filter((p) => p.n >= 100);
    const best = big[0], worst = big[big.length - 1];
    const small = byPad.filter((p) => p.n < 100);

    const survivors = toks.filter((t) => t.status === 'thriving' || t.status === 'alive').sort((a, z) => z.liq - a.liq);
    const padName = (id: string) => LAUNCHPADS.find((l) => l.id === id)?.name ?? id;

    const padRows: BarRow[] = byPad.map((x) => ({ label: x.lp.name, value: x.trading, note: `${plural(x.n, 'launch', 'launches')} · ${pct(x.alive)} alive · ${pct(x.grad)} graduated`, highlight: x === best }));
    const topGrad = [...byPad].sort((a, z) => z.grad - a.grad)[0];
    const curveSeries: Series[] = [
      { name: 'Still listed by CoinGecko', color: 'var(--muted)', points: curve.map((c) => [c.d, c.listed]), dashed: true },
      { name: 'Still trading (≥ $100/day)', color: 'var(--ink)', points: curve.map((c) => [c.d, c.trading]) },
      { name: 'Alive (≥ $10K liquidity, ≥ $1K/day)', color: 'var(--signal)', points: curve.map((c) => [c.d, c.alive]), highlight: true },
    ];
    const curveAt = (d: number) => curve.find((c) => c.d === d)!;
    const dropDay = curve.find((c) => c.d > 1 && c.trading <= curveAt(1).trading / 4)?.d;

    const ago = `${age} day${age > 1 ? 's' : ''} ago`;
    const tradingShare = share(count('thriving') + count('alive') + count('thin'), n);
    const headline =
      aliveShare < 1
        ? `${pct(100 - tradingShare, false, 1)} of Solana tokens launched ${ago} have already stopped trading`
        : `Only ${oneIn(aliveShare)} Solana tokens launched ${ago} is still alive`;

    return {
      topic: 'launches',
      params: { age: String(age) },
      generatedAt: Date.now(),
      kicker: 'Launchpad survival study',
      headline,
      dek: `We counted ${b(int(n))} launches across ${b(byPad.length)} Solana launchpads in two sample hours ${ago} and followed each to today. ${b(pct(goneShare))} have already disappeared from CoinGecko’s onchain index, ${b(pct(tradingShare))} still trade at all and ${aliveN < 0.5 ? 'none' : b(pct(aliveShare))} ${aliveN >= 0.5 && aliveN < 1.5 ? 'is' : 'are'} properly alive.`,
      keyStats: [
        { label: 'Launches counted', value: int(n) },
        { label: 'Still trading', value: pct(tradingShare) },
        { label: 'Delisted', value: pct(goneShare), tone: 'down' },
        { label: 'Alive', value: pct(aliveShare) },
      ],
      body: [
        { type: 'p', lead: true, text: `Solana launchpads mint tokens at industrial scale: ${b(int(fresh.listed / OFFSETS.length))} an hour across the platforms we track, ${b(int((fresh.byPad.get('pump-fun')?.listed ?? 0) / OFFSETS.length))} of them on pump.fun alone. We took every launch from two sample hours ${ago}, ${b(int(n))} tokens, and checked what is left of each one today. ${b(pct(goneShare))} are no longer even listed: CoinGecko drops pools that stop trading, so they are simply gone. ${b(pct(share(count('dead'), n)))} are still listed but saw under ${b('$100')} of trading in the past day. ${aliveN < 0.5 ? `Effectively none has at least ${b('$10K')} of liquidity and ${b('$1K')} of daily volume.` : `Only ${b(pct(aliveShare))}, ${oneIn(aliveShare)}, still has at least ${b('$10K')} of liquidity and ${b('$1K')} of daily volume.`}` },
        {
          type: 'fig',
          fig: { kind: 'waffle', id: 'fig1', title: `What happened to ${int(n)} Solana launches, ${age} day${age > 1 ? 's' : ''} later`, caption: 'Each square is a fixed share of launches in the sampled hours (see key). Listed tokens are judged on today’s liquidity and 24h volume across all of their pools; “Gone” are launches CoinGecko no longer lists.', parts: STATUS.map((s) => ({ label: s.label, count: count(s.key), color: s.color, note: s.note })) },
        },
        { type: 'h', text: 'Which launchpad’s tokens last longest' },
        {
          type: 'p',
          text: best && worst && best !== worst
            ? `${b(best.lp.name)} launches have the best record among launchpads with at least 100 launches in this sample: ${b(pct(best.trading))} of its ${int(best.n)} launches still trade at all, against ${b(pct(worst.trading))} of ${int(worst.n)} for ${b(worst.lp.name)}.${small.length ? ` ${list(small.map((p) => p.lp.name))} launched too few tokens in these hours (${list(small.map((p) => int(p.n)))}) to compare fairly.` : ''}${topGrad && topGrad.grad > 0 ? ` Graduation, a token filling its bonding curve and moving to a regular pool, is a different story: ${b(pct(topGrad.grad))} of ${b(topGrad.lp.name)} launches graduated.` : ''} Launchpads differ in fees, curve design and audience, so the gap says as much about who launches where as about the platform itself.`
            : best
              ? `${b(best.lp.name)} dominates the sample with ${b(int(best.n))} of ${b(int(n))} launches, and ${b(pct(best.trading))} of them still trade at all. ${small.length ? `${list(small.map((p) => p.lp.name))} launched too few tokens in these hours to compare fairly.` : ''}`
              : `No launchpad launched enough tokens in the sampled hours to compare fairly.`,
        },
        { type: 'fig', fig: { kind: 'bars', id: 'fig2', title: 'Share of launches still trading, by launchpad', caption: `Still trading: at least $100 of volume in the last 24 hours. Notes show the stricter “alive” share and graduation rate. Launchpads with fewer than 5 launches in the sampled hours are left out.`, unit: 'pct', rows: padRows, max: Math.max(5, ...padRows.map((r) => r.value)) } },
        { type: 'h', text: 'How fast they fade' },
        {
          type: 'p',
          text: `Running the same count on launches of different ages shows how quickly attention moves on. The dashed line is the share CoinGecko still lists: ${b(pct(curveAt(7).listed))} at a week, ${b(pct(curveAt(30).listed))} at a month. A day after launch, ${b(pct(curveAt(1).trading))} of tokens are still trading. At three days it is ${b(pct(curveAt(3).trading))}, at a week ${b(pct(curveAt(7).trading))}, at two weeks ${b(pct(curveAt(14).trading))} and at a month ${b(pct(curveAt(30).trading))}.${dropDay ? ` The share still trading falls below a quarter of its day-one level by day ${b(dropDay)}.` : ''} Each age is a separate pair of hours, so small differences between the later points are noise.`,
        },
        { type: 'fig', fig: { kind: 'lines', id: 'fig3', title: 'Survival curve: share of launches still active, by age', caption: `Each point is a separate pair of launch hours at that age (1, 3, 7, 14 and 30 days), measured today. Log scale, so each gridline is ten times the one below; values under 0.01% are drawn at the floor. Launches per pair of hours are taken from today’s launch rate (${int(curve[0]?.n ?? 0)}).`, unit: 'pct', log: true, series: curveSeries } },
        { type: 'pull', value: usd(medFdv), text: `is the median valuation today of launches from ${ago} that are still listed. The top 10% are above ${usd(p90Fdv)}.` },
        { type: 'h', text: 'What the survivors look like' },
        {
          type: 'p',
          text: survivors.length === 1
            ? `The only survivor in this sample is ${b(survivors[0].symbol)} (${padName(survivors[0].launchpad)}), with ${b(usd(survivors[0].liq))} of liquidity and ${b(usd(survivors[0].vol))} traded in the last day.`
            : survivors.length
            ? `The ${plural(survivors.length, 'survivor')} in this sample hold a median ${b(usd(median(survivors.map((t) => t.liq))))} of liquidity and trade a median ${b(usd(median(survivors.map((t) => t.vol))))} a day. The largest are ${list(survivors.slice(0, 3).map((t) => `${b(t.symbol)} (${padName(t.launchpad)}, ${usd(t.liq)} liquidity)`))}.`
            : `No token in this sample cleared the bar for “alive”.`,
        },
        {
          type: 'fig',
          fig: { kind: 'histogram', id: 'fig4', title: 'Fully diluted value today, launches still listed', caption: 'Number of sampled tokens in each valuation band. Delisted launches have no current valuation.', unit: 'count', bins: logBins(toks.map((t) => t.fdv).filter((v) => v > 0), [0, 1e3, 1e4, 1e5, 1e6, 1e7, 1e12], (v) => usd(v, 0)) },
        },
      ],
      observations: [
        { text: `${b(pct(goneShare))} of ${int(n)} launches from ${ago} are no longer listed by CoinGecko.`, fig: 'fig1' },
        { text: `${b(pct(tradingShare))} still trade at least $100 a day; ${b(pct(aliveShare))} are alive (≥ $10K liquidity, ≥ $1K daily volume).`, fig: 'fig1' },
        ...(best ? [{ text: `${best.lp.name} has the highest share of launches still trading, ${b(pct(best.trading))}.`, fig: 'fig2' }] : []),
        { text: `The share still trading falls from ${b(pct(curveAt(1).trading))} at one day to ${b(pct(curveAt(30).trading))} at 30 days.`, fig: 'fig3' },
        { text: `Solana launchpads produced about ${b(int(fresh.listed / OFFSETS.length))} tokens an hour in the most recent complete sample.` },
      ],
      method: [
        `Launches: for each launchpad (${LAUNCHPADS.map((l) => l.name).join(', ')}) we take two one-hour creation windows (${OFFSETS.map((o) => `${age * 24 + o}–${age * 24 + o + 1}h ago`).join(' and ')}) in CoinGecko’s onchain megafilter and count every pool listed in them exactly, by binary search over result pages.`,
        'Index correction: CoinGecko stops listing pools that go inactive, so older hours contain fewer pools. The number of launches per hour is measured on hours from one day ago, when the index is still complete, and launches missing from an older hour are counted as “Gone”.',
        'Outcome of listed tokens: we classify all of them in small hours and an evenly spread sample of result pages in busy ones, then scale the shares up to the listed count.',
        'Outcome: each token is judged on token-level data (all of its pools combined) from the tokens/multi endpoint, so a pump.fun token that migrated to PumpSwap is measured on its new pool, not its abandoned bonding curve.',
        'Buckets: Thriving ≥ $100K liquidity and ≥ $10K 24h volume; Alive ≥ $10K and ≥ $1K; Barely trading ≥ $100 24h volume; Dead below that. Bonding-curve reserves are virtual liquidity, which is why volume is part of every bucket.',
        'Survival curve: the same procedure at 1, 3, 7, 14 and 30 days, using the same two hours of the day at every age.',
      ],
      caveats: [
        'The “Gone” estimate assumes launch rates in older hours were similar to the most recent complete hours. Launch volumes swing day to day, so treat it as an estimate.',
        'A graduated token’s bonding-curve pool can go inactive and be delisted even though the token trades elsewhere. Graduation is rare (see the launchpad notes), so this understates survival only slightly.',
        'Busy hours are classified from a sample of result pages, so their shares carry sampling error.',
        'Valuation uses CoinGecko’s FDV (falling back to market cap), which can be unreliable for illiquid tokens.',
      ],
      sources: [],
      table: {
        title: 'Every classified launch (listed tokens in the sampled pages)',
        columns: [
          { key: 'symbol', label: 'Token', fmt: 'text' },
          { key: 'launchpad', label: 'Launchpad', fmt: 'text' },
          { key: 'created', label: 'Launched', fmt: 'date' },
          { key: 'status', label: 'Status', fmt: 'text' },
          { key: 'liq', label: 'Liquidity', fmt: 'usd', align: 'right' },
          { key: 'vol', label: '24h volume', fmt: 'usd', align: 'right' },
          { key: 'fdv', label: 'FDV', fmt: 'usd', align: 'right' },
          { key: 'graduated', label: 'Graduated', fmt: 'text' },
          { key: 'address', label: 'Mint', fmt: 'text' },
        ],
        rows: toks
          .sort((a, z) => z.liq - a.liq)
          .map((t) => ({ symbol: t.symbol, launchpad: padName(t.launchpad), created: t.created, status: STATUS.find((s) => s.key === t.status)!.label, liq: t.liq, vol: t.vol, fdv: t.fdv || null, graduated: t.graduated ? 'yes' : 'no', address: t.addr })),
      },
      share: { value: pct(goneShare), label: `of Solana tokens launched ${age} day${age > 1 ? 's' : ''} ago have already vanished from CoinGecko’s onchain index`, fig: 'fig1' },
    };
  },
};
