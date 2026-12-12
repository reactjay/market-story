import { dataSource } from './_lib/coingecko.js';

export default function handler(_req: any, res: any) {
  res.setHeader('content-type', 'application/json');
  res.status(200).send(JSON.stringify({ source: dataSource() }));
}
