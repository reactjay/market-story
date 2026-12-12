// Reads a Solana wallet's token holdings straight from chain (SPL Token + Token-2022 + native SOL),
// then enriches each mint with CoinGecko onchain token data (price, coingecko_coin_id, top pool).
import { dataSource, proxyCoinGecko } from './coingecko.js';

const TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const TOKEN_2022 = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PeZYYktDEdm6UtiTx';
const WSOL = 'So11111111111111111111111111111111111111112';
const ADDRESS_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

async function rpc(method: string, params: unknown[]) {
  const url = process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  const json = await res.json();
  if (json.error) throw new Error(`Solana RPC ${method}: ${json.error.message}`);
  return json.result;
}

export type Holding = {
  mint: string;
  amount: number;
  symbol?: string;
  name?: string;
  image?: string;
  priceUsd?: number;
  valueUsd?: number;
  coingeckoId?: string | null;
  topPool?: string | null;
  liquidityUsd?: number;
};

export async function getHoldings(owner: string): Promise<{ status: number; body: string }> {
  if (!ADDRESS_RE.test(owner)) return { status: 400, body: JSON.stringify({ error: 'Invalid Solana address' }) };
  try {
    const [lamports, spl, t22] = await Promise.all([
      rpc('getBalance', [owner]),
      rpc('getTokenAccountsByOwner', [owner, { programId: TOKEN_PROGRAM }, { encoding: 'jsonParsed' }]),
      rpc('getTokenAccountsByOwner', [owner, { programId: TOKEN_2022 }, { encoding: 'jsonParsed' }]).catch(() => ({ value: [] })),
    ]);
    const amounts = new Map<string, number>();
    amounts.set(WSOL, (lamports.value ?? 0) / 1e9);
    for (const acc of [...spl.value, ...t22.value]) {
      const info = acc.account.data.parsed.info;
      const ui = Number(info.tokenAmount.uiAmountString ?? info.tokenAmount.uiAmount ?? 0);
      if (ui > 0) amounts.set(info.mint, (amounts.get(info.mint) ?? 0) + ui);
    }

    // Cap enrichment calls (SOL first). Without an API key the public rate limit is tight.
    const keyed = dataSource() !== 'keyless';
    const mints = [...amounts.keys()].slice(0, keyed ? 300 : 60);
    const meta = new Map<string, any>();
    const chunks: string[][] = [];
    for (let i = 0; i < mints.length; i += 30) chunks.push(mints.slice(i, i + 30));
    const concurrency = keyed ? 5 : 1;
    for (let i = 0; i < chunks.length; i += concurrency) {
      const batch = await Promise.all(
        chunks.slice(i, i + concurrency).map((chunk) =>
          proxyCoinGecko(`/onchain/networks/solana/tokens/multi/${chunk.join(',')}`, new URLSearchParams({ include: 'top_pools' })),
        ),
      );
      for (const r of batch) {
        if (r.status !== 200) continue;
        for (const t of JSON.parse(r.body).data ?? []) meta.set(t.attributes.address, t);
      }
    }

    const holdings: Holding[] = mints.map((mint) => {
      const t = meta.get(mint);
      const a = t?.attributes;
      const amount = amounts.get(mint)!;
      const price = a?.price_usd ? Number(a.price_usd) : undefined;
      const topPoolId: string | undefined = t?.relationships?.top_pools?.data?.[0]?.id;
      return {
        mint,
        amount,
        symbol: mint === WSOL ? 'SOL' : a?.symbol,
        name: mint === WSOL ? 'Solana' : a?.name,
        image: a?.image_url && a.image_url !== 'missing.png' ? a.image_url : undefined,
        priceUsd: price,
        valueUsd: price !== undefined ? price * amount : undefined,
        coingeckoId: mint === WSOL ? 'solana' : a?.coingecko_coin_id ?? null,
        topPool: topPoolId ? topPoolId.replace(/^solana_/, '') : null,
        liquidityUsd: a?.total_reserve_in_usd ? Number(a.total_reserve_in_usd) : undefined,
      };
    });
    // Rank by value you could realistically exit: a $7M "position" in a $500 pool is spam, not wealth.
    const exitable = (h: Holding) => Math.min(h.valueUsd ?? -1, h.mint === WSOL ? Infinity : h.liquidityUsd ?? 0);
    holdings.sort((x, y) => exitable(y) - exitable(x));
    return { status: 200, body: JSON.stringify({ owner, holdings, scanned: mints.length, total: amounts.size }) };
  } catch (e) {
    return { status: 502, body: JSON.stringify({ error: (e as Error).message }) };
  }
}
