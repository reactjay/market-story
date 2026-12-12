import { proxyCoinGecko } from './_lib/coingecko.js';

export default async function handler(req: any, res: any) {
  const url = new URL(req.url, 'http://localhost');
  const p = url.searchParams.get('p') || '';
  const out = await proxyCoinGecko(p, url.searchParams);
  res.setHeader('content-type', 'application/json');
  res.setHeader('x-data-source', out.source);
  // let Vercel's CDN share cached responses between readers of the same story
  if (out.status === 200) res.setHeader('cache-control', `s-maxage=${out.ttl ?? 300}, stale-while-revalidate=${(out.ttl ?? 300) * 4}`);
  res.status(out.status).send(out.body);
}
