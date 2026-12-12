// Runs story generators in Node against the real API (no browser). Usage: npx tsx scripts/try.ts [topic ...]
import fs from 'node:fs';
for (const line of fs.readFileSync('.env', 'utf8').split('\n')) { const m = line.match(/^([A-Z_]+)=(.*)$/); if (m) process.env[m[1]] = m[2]; }
const { proxyCoinGecko } = await import('../api/_lib/coingecko.ts');
const { getHoldings } = await import('../api/_lib/solana.ts');
const { TOPICS } = await import('../src/stories/index.ts');
const { endpointOf } = await import('../src/lib/cg.ts');

const want = process.argv.slice(2);
for (const topic of TOPICS.filter((t) => !want.length || want.includes(t.id))) {
  const ledger = new Map<string, number>();
  const ctx = {
    log: (m: string) => console.log('   ·', m),
    cg: async (path: string, params: Record<string, any> = {}) => {
      ledger.set(endpointOf(path), (ledger.get(endpointOf(path)) ?? 0) + 1);
      const r = await proxyCoinGecko(path, new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)])));
      if (r.status !== 200) throw new Error(`${path} → ${r.status} ${r.body.slice(0, 120)}`);
      return JSON.parse(r.body);
    },
    api: async (p: string) => JSON.parse((await getHoldings(new URL(p, 'http://x').searchParams.get('owner')!)).body),
  };
  const defaults = Object.fromEntries(topic.params.map((p) => [p.key, p.default]));
  const t0 = Date.now();
  try {
    const s = await topic.run(defaults, ctx as any);
    console.log(`\n■ ${topic.id} (${((Date.now() - t0) / 1000).toFixed(1)}s, ${[...ledger.values()].reduce((a, b) => a + b, 0)} calls)`);
    console.log('  H:', s.headline.replace(/\*\*/g, ''));
    console.log('  D:', s.dek.replace(/\*\*/g, ''));
    console.log('  K:', s.keyStats.map((k) => `${k.label}=${k.value}`).join(' | '));
    for (const blk of s.body) if (blk.type === 'p') console.log('  P:', blk.text.replace(/\*\*/g, '').slice(0, 400));
    else if (blk.type === 'fig') console.log(`  F: [${blk.fig.kind}] ${blk.fig.title} :: ${JSON.stringify((blk.fig as any).rows?.slice(0, 3) ?? (blk.fig as any).bins ?? (blk.fig as any).parts ?? (blk.fig as any).series?.map((x: any) => `${x.name}:${x.points.length}`) ?? (blk.fig as any).points?.length).slice(0, 300)}`);
    console.log('  rows:', s.table.rows.length);
  } catch (e) {
    console.log(`\n✗ ${topic.id}: ${(e as Error).stack?.split('\n').slice(0, 4).join(' | ')}`);
  }
}
