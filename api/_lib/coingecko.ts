// Server-side CoinGecko proxy. The API key never reaches the browser.
// Only an allowlist of read-only endpoints can be called, and responses are cached
// in memory to stay well inside rate limits.

type Upstream = { url: string; headers: Record<string, string>; source: string };

const SOL = '[1-9A-HJ-NP-Za-km-z]{32,44}';
const ALLOW: { re: RegExp; ttl: number }[] = [
  { re: /^\/search$/, ttl: 3600 },
  { re: /^\/global$/, ttl: 600 },
  { re: /^\/coins\/markets$/, ttl: 600 },
  { re: /^\/coins\/categories$/, ttl: 900 },
  { re: /^\/coins\/[a-z0-9-]+$/, ttl: 3600 },
  { re: /^\/coins\/[a-z0-9-]+\/market_chart$/, ttl: 1800 },
  { re: /^\/onchain\/pools\/megafilter$/, ttl: 900 },
  { re: new RegExp(`^/onchain/networks/solana/pools/${SOL}$`), ttl: 300 },
  { re: new RegExp(`^/onchain/networks/solana/pools/${SOL}/ohlcv/(day|hour)$`), ttl: 900 },
  { re: new RegExp(`^/onchain/networks/solana/tokens/multi/[1-9A-HJ-NP-Za-km-z,]{32,1500}$`), ttl: 300 },
  { re: new RegExp(`^/onchain/networks/solana/tokens/${SOL}/info$`), ttl: 3600 },
];

const cache = new Map<string, { at: number; ttl: number; status: number; body: string; source: string }>();

function env(name: string): string {
  return (typeof process !== 'undefined' && process.env[name]) || '';
}

export function dataSource(): string {
  const key = env('COINGECKO_API_KEY');
  if (!key) return 'keyless';
  return env('COINGECKO_PLAN') === 'demo' ? 'coingecko-demo' : 'coingecko-pro';
}

function upstream(pathAndQuery: string): Upstream {
  const key = env('COINGECKO_API_KEY');
  const plan = env('COINGECKO_PLAN') || 'pro';
  if (key && plan === 'demo') {
    return { url: `https://api.coingecko.com/api/v3${pathAndQuery}`, headers: { 'x-cg-demo-api-key': key }, source: 'coingecko-demo' };
  }
  if (key) {
    return { url: `https://pro-api.coingecko.com/api/v3${pathAndQuery}`, headers: { 'x-cg-pro-api-key': key }, source: 'coingecko-pro' };
  }
  // No key configured: CoinGecko's public endpoints. Onchain data without a key is served by
  // GeckoTerminal (CoinGecko's onchain product) which exposes the same schema without the /onchain prefix.
  if (pathAndQuery.startsWith('/onchain/')) {
    return { url: `https://api.geckoterminal.com/api/v2${pathAndQuery.slice('/onchain'.length)}`, headers: {}, source: 'keyless' };
  }
  return { url: `https://api.coingecko.com/api/v3${pathAndQuery}`, headers: {}, source: 'keyless' };
}

export async function proxyCoinGecko(rawPath: string, query: URLSearchParams): Promise<{ status: number; body: string; source: string; ttl?: number }> {
  const path = rawPath.startsWith('/') ? rawPath : `/${rawPath}`;
  const rule = ALLOW.find((r) => r.re.test(path));
  if (!rule) return { status: 400, body: JSON.stringify({ error: `Endpoint not allowed: ${path}` }), source: 'none' };

  const qs = new URLSearchParams(query);
  qs.delete('p');
  const q = qs.toString();
  const pathAndQuery = q ? `${path}?${q}` : path;

  const hit = cache.get(pathAndQuery);
  if (hit && Date.now() - hit.at < hit.ttl * 1000) return hit;

  const up = upstream(pathAndQuery);
  let res: Response | undefined;
  for (let attempt = 0; attempt < 3; attempt++) {
    res = await fetch(up.url, { headers: { accept: 'application/json', ...up.headers } });
    if (res.status !== 429) break;
    await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)));
  }
  const body = await res!.text();
  const out = { status: res!.status, body, source: up.source, ttl: rule.ttl };
  if (res!.ok) cache.set(pathAndQuery, { ...out, at: Date.now(), ttl: rule.ttl });
  if (cache.size > 500) cache.delete(cache.keys().next().value as string);
  return out;
}
