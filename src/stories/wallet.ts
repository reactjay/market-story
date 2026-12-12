import type { Story, Topic } from './types';
import { change, share, sum, daily, valueAt } from '../lib/stats';
import { b, pct, usd, list, int, plural } from '../lib/nlg';

export const DEMO_WALLET = '86xCnPeV69n6t3DnyGvkKobf9FdN2H9oiVDdaMpo2MMY';
type H = { mint: string; amount: number; symbol?: string; name?: string; image?: string; priceUsd?: number; valueUsd?: number; coingeckoId?: string | null; topPool?: string | null; liquidityUsd?: number };

export const wallet: Topic = {
  id: 'wallet',
  number: '06',
  kicker: 'Portfolio story',
  question: 'What story does your Solana wallet tell?',
  blurb: 'Reads any Solana wallet onchain and writes its month: what it holds, how it moved against SOL, how concentrated it is and what would be hard to sell.',
  data: ['Solana mainnet token accounts (SPL and Token-2022)', 'Onchain token prices and liquidity', '30-day price history'],
  params: [{ key: 'address', label: 'Wallet', input: 'address', placeholder: 'Paste a Solana address or connect a wallet', default: DEMO_WALLET }],
  async run(params, ctx): Promise<Story> {
    const address = (params.address || DEMO_WALLET).trim();
    ctx.log(`Reading token accounts for ${address.slice(0, 4)}…${address.slice(-4)} from Solana mainnet`);
    const res = await ctx.api<{ holdings: H[]; total: number; error?: string }>(`/api/holdings?owner=${encodeURIComponent(address)}`);
    if (!res.holdings) throw new Error(res.error || 'Could not read this wallet.');
    const priced = res.holdings.filter((h) => (h.valueUsd ?? 0) > 0);
    const real = priced.filter((h) => h.symbol === 'SOL' || ((h.liquidityUsd ?? 0) >= 5000 && (h.valueUsd ?? 0) >= 1)).sort((a, z) => z.valueUsd! - a.valueUsd!);
    const illiquid = priced.filter((h) => !real.includes(h));
    if (!real.length) throw new Error('This wallet has no liquid token holdings to write about.');
    ctx.log(`${res.total} token accounts, ${real.length} with real liquidity. Fetching 30 days of prices for the largest`);

    const top = real.slice(0, 10);
    const hist = await Promise.all(
      top.map(async (h): Promise<[number, number][]> => {
        if (h.coingeckoId) {
          const r = await ctx.cg<any>(`/coins/${h.coingeckoId}/market_chart`, { vs_currency: 'usd', days: 30, interval: 'daily' }).catch(() => null);
          if (r?.prices?.length) return daily(r.prices);
        }
        if (h.topPool) {
          const r = await ctx.cg<any>(`/onchain/networks/solana/pools/${h.topPool}/ohlcv/day`, { aggregate: 1, limit: 31, currency: 'usd', token: h.mint }).catch(() => null);
          const list_ = (r?.data?.attributes?.ohlcv_list ?? []) as number[][];
          return list_.map((k) => [k[0] * 1000, k[4]] as [number, number]).sort((a, z) => a[0] - z[0]);
        }
        return [];
      }),
    );
    const solHist = daily((await ctx.cg<any>('/coins/solana/market_chart', { vs_currency: 'usd', days: 30, interval: 'daily' })).prices);

    ctx.log('Writing the story');
    const total = sum(real.map((h) => h.valueUsd!));
    const weights = real.map((h) => h.valueUsd! / total);
    const effN = 1 / sum(weights.map((w) => w * w));
    const big = real[0];
    const rets = top.map((h, i) => ({ h, r: hist[i].length > 5 ? change(hist[i][0][1], hist[i][hist[i].length - 1][1]) : NaN })).filter((x) => Number.isFinite(x.r));
    const days = solHist.map((p) => p[0]);
    const covered = top.filter((_, i) => hist[i].length > 5);
    const pv: [number, number][] = days.map((t) => [t, sum(covered.map((h) => h.amount * valueAt(hist[top.indexOf(h)], t)))]);
    const pvChg = pv.length > 1 ? change(pv[0][1], pv[pv.length - 1][1]) : NaN;
    const solChg = change(solHist[0][1], solHist[solHist.length - 1][1]);
    const solPath: [number, number][] = solHist.map(([t, v]) => [t, (pv[0]?.[1] ?? 0) * (v / solHist[0][1])]);
    const best = [...rets].sort((a, z) => z.r - a.r)[0], worst = [...rets].sort((a, z) => a.r - z.r)[0];
    const exitRisk = real.filter((h) => h.symbol !== 'SOL' && h.liquidityUsd && h.valueUsd! / h.liquidityUsd > 0.02).sort((a, z) => z.valueUsd! / z.liquidityUsd! - a.valueUsd! / a.liquidityUsd!);
    const sym = (h: H) => h.symbol ?? h.mint.slice(0, 4);
    const short = `${address.slice(0, 4)}…${address.slice(-4)}`;
    const diff = pvChg - solChg;
    // what could realistically be sold: a position cannot be exited for more than ~the token's whole DEX liquidity
    const exitable = sum(real.map((h) => (h.symbol === 'SOL' ? h.valueUsd! : Math.min(h.valueUsd!, h.liquidityUsd ?? 0))));

    return {
      topic: 'wallet',
      params: { address },
      generatedAt: Date.now(),
      kicker: `Portfolio story · ${short}`,
      headline: Number.isFinite(pvChg)
        ? `This wallet ${pvChg >= 0 ? 'gained' : 'lost'} ${pct(Math.abs(pvChg))} in a month, ${Math.abs(diff) < 1 ? 'in line with' : diff > 0 ? `${diff.toFixed(1)} points better than` : `${(-diff).toFixed(1)} points worse than`} holding SOL`
        : `A ${usd(total)} Solana wallet, ${pct(share(big.valueUsd!, total), false, 0)} of it in ${sym(big)}`,
      dek: `${short} holds ${b(usd(total))} across ${b(real.length)} liquid tokens. ${b(sym(big))} is ${b(pct(share(big.valueUsd!, total)))} of it. ${illiquid.length ? `Another ${b(plural(illiquid.length, 'token'))} ${illiquid.length === 1 ? 'shows' : 'show'} a price but ${illiquid.length === 1 ? 'has' : 'have'} almost no liquidity to sell into.` : ''}`,
      keyStats: [
        { label: 'Liquid value', value: usd(total) },
        { label: '30d, same holdings', value: pct(pvChg, true), tone: pvChg >= 0 ? 'up' : 'down' },
        { label: 'SOL, 30d', value: pct(solChg, true), tone: solChg >= 0 ? 'up' : 'down' },
        { label: 'Sellable, at most', value: usd(exitable), tone: exitable < total * 0.8 ? 'down' : undefined },
      ],
      body: [
        { type: 'p', lead: true, text: `We read wallet ${b(short)} straight from Solana mainnet: ${b(int(res.total))} token accounts, of which ${b(real.length)} hold tokens with real liquidity, together worth ${b(usd(total))}. The largest position is ${b(sym(big))} at ${b(usd(big.valueUsd!))}, followed by ${list(real.slice(1, 4).map((h) => `${b(sym(h))} (${usd(h.valueUsd!)})`))}.` },
        { type: 'fig', fig: { kind: 'bars', id: 'fig1', title: 'What the wallet holds', caption: 'Share of liquid value by token. Tokens with under $5K of pool liquidity are excluded.', unit: 'pct', rows: real.slice(0, 12).map((h, i) => ({ label: h.name ?? sym(h), value: share(h.valueUsd!, total), note: `${usd(h.valueUsd!)} · ${sym(h)}`, highlight: i === 0, image: h.image })) } },
        { type: 'h', text: 'The month, against SOL' },
        { type: 'p', text: Number.isFinite(pvChg) ? `Holding today’s balances for the past 30 days, the wallet ${pvChg >= 0 ? 'would have gained' : 'would have lost'} ${b(pct(Math.abs(pvChg)))}. The same money in SOL ${solChg >= 0 ? 'gained' : 'lost'} ${b(pct(Math.abs(solChg)))}. ${best ? `${b(sym(best.h))} did best (${pct(best.r, true)}) and ${b(sym(worst.h))} worst (${pct(worst.r, true)}).` : ''}` : 'Not enough price history was available for the month.' },
        { type: 'fig', fig: { kind: 'lines', id: 'fig2', title: 'Wallet value over 30 days vs the same money in SOL', caption: `Today’s balances priced on each day. Covers the ${covered.length} largest holdings.`, unit: 'usd', series: [{ name: 'This wallet', color: 'var(--signal)', points: pv, highlight: true }, { name: 'Same value in SOL', color: 'var(--ink)', points: solPath, dashed: true }] } },
        { type: 'fig', fig: { kind: 'bars', id: 'fig3', title: '30-day price change of each holding', caption: 'Largest ten holdings with price history.', unit: 'pct', signed: true, rows: [...rets].sort((a, z) => z.r - a.r).map((x) => ({ label: sym(x.h), value: x.r, note: usd(x.h.valueUsd!) })) } },
        { type: 'h', text: 'Concentration and exit risk' },
        { type: 'p', text: `Weighted by size, the wallet behaves like ${b(effN.toFixed(1))} equal holdings${effN < 2 ? ', which means it is essentially a single bet' : effN < 4 ? ', a concentrated portfolio' : ', reasonably spread'}. ${exitRisk.length ? `${b(exitRisk.length)} ${exitRisk.length === 1 ? 'position is' : 'positions are'} larger than 2% of ${exitRisk.length === 1 ? 'its' : 'their'} token’s total DEX liquidity, so selling would move the price: ${list(exitRisk.slice(0, 3).map((h) => `${b(sym(h))} (${pct(share(h.valueUsd!, h.liquidityUsd!))} of liquidity)`))}.${exitable < total * 0.8 ? ` Capping each position at its token’s total DEX liquidity, at most ${b(usd(exitable))} of the ${b(usd(total))} quoted value could actually be sold.` : ''}` : 'Every position is small relative to its token’s DEX liquidity, so all of it could be sold without moving prices much.'}` },
        ...(exitRisk.length ? [{ type: 'fig' as const, fig: { kind: 'bars' as const, id: 'fig4', title: 'Position size as a share of the token’s DEX liquidity', caption: 'Above ~2%, exiting in one go would noticeably move the price.', unit: 'pct' as const, rows: exitRisk.slice(0, 10).map((h) => ({ label: sym(h), value: share(h.valueUsd!, h.liquidityUsd!), note: `${usd(h.valueUsd!)} position · ${usd(h.liquidityUsd!)} liquidity` })) } }] : []),
        ...(illiquid.length ? [{ type: 'pull' as const, value: plural(illiquid.length, 'token'), text: `in this wallet show a price but have less than $5K of liquidity. Most are airdrops or dead launches; their quoted value of ${usd(sum(illiquid.map((h) => h.valueUsd ?? 0)))} cannot realistically be sold.` }] : []),
      ],
      observations: [
        { text: `Liquid value ${b(usd(total))} across ${real.length} tokens; ${sym(big)} is ${b(pct(share(big.valueUsd!, total)))}.`, fig: 'fig1' },
        { text: `Same holdings over 30 days: ${b(pct(pvChg, true))}, vs ${b(pct(solChg, true))} for SOL.`, fig: 'fig2' },
        { text: `Effective number of holdings: ${b(effN.toFixed(1))}.` },
        ...(exitRisk.length ? [{ text: `${exitRisk.length} position(s) exceed 2% of their token’s DEX liquidity.`, fig: 'fig4' }] : []),
      ],
      method: [
        'Holdings are read from Solana mainnet RPC: native SOL (getBalance) and every SPL Token and Token-2022 account (getTokenAccountsByOwner). Nothing is signed.',
        'Each mint is priced with CoinGecko onchain token data (tokens/multi), which also gives total DEX liquidity. Tokens with under $5K liquidity are treated as illiquid.',
        'The 30-day path prices today’s balances on each past day: coins/{id}/market_chart for listed coins, the top Solana pool’s daily OHLCV otherwise. It shows how the current bag moved, not the wallet’s actual trades.',
        'Effective holdings = 1 / Σ(weight²), the inverse Herfindahl index.',
      ],
      caveats: ['Balances may have changed during the month; this story does not read transaction history.', 'DeFi positions (LP tokens, lending deposits) are only counted if the receipt token has a price and liquidity.'],
      sources: [],
      table: {
        title: 'Holdings',
        columns: [
          { key: 'symbol', label: 'Token', fmt: 'text' },
          { key: 'amount', label: 'Amount', fmt: 'num', align: 'right' },
          { key: 'price', label: 'Price', fmt: 'usd', align: 'right' },
          { key: 'value', label: 'Value', fmt: 'usd', align: 'right' },
          { key: 'liq', label: 'DEX liquidity', fmt: 'usd', align: 'right' },
          { key: 'mint', label: 'Mint', fmt: 'text' },
        ],
        rows: [...real, ...illiquid].map((h) => ({ symbol: sym(h), amount: h.amount, price: h.priceUsd ?? null, value: h.valueUsd ?? null, liq: h.liquidityUsd ?? null, mint: h.mint })),
      },
      share: { value: pct(pvChg, true), label: `30-day move of wallet ${short}, against ${pct(solChg, true)} for SOL`, fig: 'fig2' },
    };
  },
};
