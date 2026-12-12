import { getHoldings } from './_lib/solana.js';

export default async function handler(req: any, res: any) {
  const url = new URL(req.url, 'http://localhost');
  const out = await getHoldings(url.searchParams.get('owner') || '');
  res.setHeader('content-type', 'application/json');
  res.status(out.status).send(out.body);
}
