import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, MotionConfig } from 'motion/react';
import { TOPICS, topicById } from './stories';
import type { Story, Topic } from './stories/types';
import { makeCtx } from './lib/cg';
import { Logo, LogoMark, Wordmark } from './components/Logo';
import { StoryView } from './components/StoryView';
import { FigureView } from './components/Charts';
import { ShareModal } from './components/ShareCard';
import { plain } from './components/RichText';
import { DEMO_WALLET } from './stories/wallet';

type StoryRoute = { view: 'story' | 'embed'; topic: string; params: Record<string, string>; fig?: string };
type Route = { view: 'home' } | StoryRoute;

function parse(): Route {
  const h = location.hash.replace(/^#/, '');
  const [path, qs = ''] = h.split('?');
  const parts = path.split('/').filter(Boolean);
  const q = Object.fromEntries(new URLSearchParams(qs));
  if ((parts[0] === 'story' || parts[0] === 'embed') && topicById(parts[1])) {
    const { fig, ...params } = q;
    return { view: parts[0] as 'story' | 'embed', topic: parts[1], params, fig };
  }
  return { view: 'home' };
}
const href = (topic: string, params: Record<string, string>, view = 'story') => `#/${view}/${topic}?${new URLSearchParams(params)}`;
const withDefaults = (t: Topic, p: Record<string, string>) => ({ ...Object.fromEntries(t.params.map((d) => [d.key, d.default])), ...p });

type Run = { key: string; status: 'running' | 'done' | 'error'; logs: { t: number; msg: string }[]; calls: number; story?: Story; error?: string; started: number };
const cache = new Map<string, Story>();

export default function App() {
  const [route, setRoute] = useState<Route>(parse);
  const [run, setRun] = useState<Run | null>(null);
  const [share, setShare] = useState<false | 'image' | 'video'>(false);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => (localStorage.getItem('ms-theme') as 'light' | 'dark') || 'light');
  const [source, setSource] = useState('');
  const runId = useRef(0);

  useEffect(() => {
    const on = () => setRoute(parse());
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('ms-theme', theme);
  }, [theme]);
  useEffect(() => {
    fetch('/api/status').then((r) => r.json()).then((j) => setSource(j.source)).catch(() => setSource('offline'));
  }, []);

  const generate = useCallback(async (topic: Topic, params: Record<string, string>) => {
    const p = withDefaults(topic, params);
    const key = `${topic.id}?${new URLSearchParams(p)}`;
    if (cache.has(key)) {
      setRun({ key, status: 'done', logs: [], calls: 0, story: cache.get(key), started: Date.now() });
      return;
    }
    const id = ++runId.current;
    const started = Date.now();
    setRun({ key, status: 'running', logs: [], calls: 0, started });
    let calls = 0;
    const ctx = makeCtx((msg) => id === runId.current && setRun((r) => (r && r.key === key ? { ...r, logs: [...r.logs, { t: Date.now() - started, msg }] } : r)));
    const cg = ctx.cg;
    ctx.cg = ((path: string, q?: Record<string, string | number | undefined>) => {
      calls++;
      if (id === runId.current) setRun((r) => (r && r.key === key ? { ...r, calls } : r));
      return cg(path, q);
    }) as typeof ctx.cg;
    try {
      const story = await topic.run(p, ctx);
      story.sources = ctx.sources();
      cache.set(key, story);
      if (id === runId.current) setRun((r) => (r && r.key === key ? { ...r, status: 'done', story } : r));
    } catch (e) {
      if (id === runId.current) setRun((r) => (r && r.key === key ? { ...r, status: 'error', error: (e as Error).message } : r));
    }
  }, []);

  useEffect(() => {
    if (route.view === 'home') return;
    const t = topicById(route.topic)!;
    if (!t) return;
    generate(t, route.params);
    if (route.view === 'story') scrollTo({ top: 0 });
  }, [route, generate]);

  const go = (topic: string, params: Record<string, string> = {}) => {
    const t = topicById(topic)!;
    location.hash = href(topic, withDefaults(t, params));
  };

  if (route.view === 'embed') return <Embed route={route} run={run} />;

  const topic = route.view === 'story' ? topicById(route.topic)! : null;
  const params = topic && route.view === 'story' ? withDefaults(topic, route.params) : {};
  const link = topic ? `${location.origin}/${href(topic.id, params)}` : location.origin;

  return (
    <MotionConfig reducedMotion="user">
      <div className="grain" aria-hidden />
      <Masthead theme={theme} setTheme={setTheme} source={source} compact={route.view !== 'home'} />
      <main>
        <AnimatePresence mode="wait">
          {route.view === 'home' && (
            <motion.div key="home" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              <Home onGo={go} />
            </motion.div>
          )}
          {topic && run?.status === 'running' && (
            <motion.div key={'run' + run.key} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, y: -10 }}>
              <PressRoom topic={topic} run={run} />
            </motion.div>
          )}
          {topic && run?.status === 'error' && (
            <motion.div key="err" className="press" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
              <span className="eyebrow">Story could not be written</span>
              <h2>{run.error}</h2>
              <p>Nothing was invented to fill the gap. Try again, or pick other settings.</p>
              <div className="row">
                <button className="btn primary" onClick={() => { cache.delete(run.key); generate(topic, params); }}>Try again</button>
                <a className="btn ghost" href="#/">All stories</a>
              </div>
            </motion.div>
          )}
          {topic && run?.status === 'done' && run.story && (
            <motion.div key={'story' + run.key} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              <StoryView story={run.story} topic={topic} params={params} onParams={(p) => go(topic.id, p)} onShare={(m) => setShare(m)} onTopic={(id) => go(id)} />
            </motion.div>
          )}
        </AnimatePresence>
      </main>
      <Footer />
      <AnimatePresence>{share && run?.story && <ShareModal story={run.story} link={link} theme={theme} initialMode={share} onClose={() => setShare(false)} />}</AnimatePresence>
    </MotionConfig>
  );
}

function Masthead({ theme, setTheme, source, compact }: { theme: string; setTheme: (t: 'light' | 'dark') => void; source: string; compact: boolean }) {
  const today = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  return (
    <header className={`masthead${compact ? ' compact' : ''}`}>
      <div className="mh-strip">
        <span>{today}</span>
        <span className="mh-mid">Solana edition · Stories written from live market data</span>
        <span className="mh-right">
          <span className={`src-pill ${source}`}><i />{source === 'coingecko-pro' ? 'CoinGecko Pro API' : source === 'keyless' ? 'CoinGecko public API' : source || '…'}</span>
          <button className="theme" onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')} aria-label="Toggle theme">{theme === 'light' ? '◐' : '◑'}</button>
        </span>
      </div>
      {compact ? (
        <div className="mh-bar">
          <Logo />
          <nav>
            {TOPICS.map((t) => (
              <a key={t.id} href={`#/story/${t.id}`}>{t.kicker}</a>
            ))}
          </nav>
        </div>
      ) : (
        <a className="mh-title" href="#/">
          <LogoMark size={64} />
          <Wordmark big />
        </a>
      )}
    </header>
  );
}

function Home({ onGo }: { onGo: (topic: string, params?: Record<string, string>) => void }) {
  return (
    <div className="home">
      <section className="hero">
        <motion.h1 initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }}>
          Every market has a story. <em>We write it from the data.</em>
        </motion.h1>
        <motion.div className="hero-side" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.3 }}>
          <p>Pick a question about Solana’s markets. Market Story pulls the numbers from CoinGecko live, runs the analysis and writes the report: a headline, interactive charts, comparisons, key observations and a shareable graphic.</p>
          <ol className="how">
            <li><b>No invented explanations.</b> Every sentence is generated from a computed figure.</li>
            <li><b>Method on the page.</b> Definitions, limits and every API call are listed.</li>
            <li><b>Data you can take.</b> Each story ships its full table as CSV and a live embed.</li>
          </ol>
        </motion.div>
      </section>

      <section className="generator">
        <div className="gen-head">
          <span className="eyebrow"><b>The Story Generator</b> · six questions, written fresh each time</span>
        </div>
        <motion.div className="topics" initial="h" animate="v" variants={{ v: { transition: { staggerChildren: 0.07, delayChildren: 0.2 } } }}>
          {TOPICS.map((t) => <TopicCard key={t.id} topic={t} onGo={onGo} />)}
        </motion.div>
      </section>
    </div>
  );
}

function TopicCard({ topic, onGo }: { topic: Topic; onGo: (topic: string, params?: Record<string, string>) => void }) {
  const [params, setParams] = useState<Record<string, string>>(Object.fromEntries(topic.params.map((p) => [p.key, p.default])));
  const [wErr, setWErr] = useState('');
  const isWallet = topic.id === 'wallet';
  async function connect() {
    const w = (window as any).phantom?.solana ?? (window as any).solflare ?? (window as any).backpack ?? (window as any).solana;
    if (!w) { setWErr('No Solana wallet extension found. Paste an address instead.'); return; }
    try {
      const r = await w.connect();
      const pk = (r?.publicKey ?? w.publicKey)?.toString();
      if (pk) onGo('wallet', { address: pk });
    } catch { setWErr('Connection was cancelled.'); }
  }
  return (
    <motion.div className={`topic${isWallet ? ' wallet' : ''}`} variants={{ h: { opacity: 0, y: 24 }, v: { opacity: 1, y: 0, transition: { duration: 0.6, ease: [0.22, 1, 0.36, 1] } } }}>
      <div className="t-top">
        <span className="t-no">{topic.number}</span>
        <span className="t-k">{topic.kicker}</span>
      </div>
      <h2>{topic.question}</h2>
      <p>{topic.blurb}</p>
      <ul className="t-data">{topic.data.map((d) => <li key={d}>{d}</li>)}</ul>
      <div className="t-params">
        {topic.params.map((pd) =>
          'options' in pd ? (
            <div className="seg" key={pd.key}>
              {pd.options.map((o) => (
                <button key={o.value} className={params[pd.key] === o.value ? 'on' : ''} onClick={() => setParams({ ...params, [pd.key]: o.value })}>{o.label}</button>
              ))}
            </div>
          ) : (
            <div className="addr" key={pd.key}>
              <input value={params[pd.key] === DEMO_WALLET ? '' : params[pd.key]} placeholder={pd.placeholder} onChange={(e) => setParams({ ...params, [pd.key]: e.target.value.trim() })} spellCheck={false} />
            </div>
          ),
        )}
      </div>
      {wErr && <div className="t-err">{wErr}</div>}
      <div className="t-go">
        {isWallet ? (
          <>
            <button className="btn primary" onClick={() => onGo('wallet', { address: params.address || DEMO_WALLET })}>{params.address && params.address !== DEMO_WALLET ? 'Write this wallet’s story' : 'Try a demo wallet'} →</button>
            <button className="btn ghost" onClick={connect}>Connect wallet</button>
          </>
        ) : (
          <button className="btn primary" onClick={() => onGo(topic.id, params)}>Generate story →</button>
        )}
      </div>
    </motion.div>
  );
}

function PressRoom({ topic, run }: { topic: Topic; run: Run }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const i = setInterval(() => tick((n) => n + 1), 100);
    return () => clearInterval(i);
  }, []);
  const secs = ((Date.now() - run.started) / 1000).toFixed(1);
  return (
    <section className="press">
      <span className="eyebrow"><span className="k-no">{topic.number}</span> {topic.kicker} · writing now</span>
      <h2>{topic.question}</h2>
      <div className="press-meta">
        <span><b>{run.calls}</b> CoinGecko calls</span>
        <span><b>{secs}</b>s</span>
      </div>
      <ol className="press-log">
        <AnimatePresence initial={false}>
          {run.logs.map((l, i) => (
            <motion.li key={i} initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} className={i === run.logs.length - 1 ? 'now' : 'done'}>
              <span className="pl-t">{(l.t / 1000).toFixed(1)}s</span>
              <span className="pl-i">{i === run.logs.length - 1 ? <i className="spin" /> : '✓'}</span>
              {l.msg}
            </motion.li>
          ))}
        </AnimatePresence>
      </ol>
      <div className="press-lines" aria-hidden>
        {Array.from({ length: 6 }).map((_, i) => <span key={i} style={{ width: `${[92, 100, 84, 96, 70, 88][i]}%`, animationDelay: `${i * 0.12}s` }} />)}
      </div>
    </section>
  );
}

function Embed({ route, run }: { route: StoryRoute; run: Run | null }) {
  const story = run?.story;
  const fig = story?.body.flatMap((b) => (b.type === 'fig' ? [b.fig] : [])).find((f) => f.id === (route.fig || story?.share.fig));
  const link = `${location.origin}/${href(route.topic, route.params)}`;
  return (
    <div className="embed">
      {!story && <div className="embed-load">{run?.status === 'error' ? run.error : 'Loading live data from CoinGecko…'}</div>}
      {story && fig && (
        <>
          <a className="embed-h" href={link} target="_blank" rel="noreferrer">{plain(story.headline)}</a>
          <FigureView fig={fig} />
          <div className="embed-foot">
            <a href={link} target="_blank" rel="noreferrer"><LogoMark size={16} animate={false} /> Market Story</a>
            <span>Data: CoinGecko · updated {new Date(story.generatedAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })} UTC</span>
          </div>
        </>
      )}
    </div>
  );
}

function Footer() {
  return (
    <footer className="foot">
      <div className="foot-mark"><Wordmark big /></div>
      <div className="foot-cols">
        <div>
          <span className="eyebrow">Data</span>
          <p>Market, category and onchain data provided by <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">CoinGecko</a>. Wallet holdings read directly from Solana mainnet.</p>
          <a className="cg" href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer"><img src="https://static.coingecko.com/s/coingecko-logo-8903d34ce19ca4be1c81f0db30e924154750d208683fad7ae6f2ce06c76d0a56.png" alt="CoinGecko" /></a>
        </div>
        <div>
          <span className="eyebrow">Principles</span>
          <p>Stories are written by rules from computed numbers, never by a language model. If the data cannot support a sentence, the sentence is not written.</p>
        </div>
        <div>
          <span className="eyebrow">Built for</span>
          <p>Long Tail: Analytics, Data &amp; Media, CoinGecko × Superteam, December 2026. Not financial advice.</p>
        </div>
      </div>
    </footer>
  );
}
