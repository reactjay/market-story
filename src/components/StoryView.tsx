import { motion } from 'motion/react';
import type { Story, Topic, Block } from '../stories/types';
import { FigureView } from './Charts';
import { Rich, plain } from './RichText';
import { DataTable, toCsv } from './DataTable';
import { TOPICS } from '../stories';

const fade = { initial: { opacity: 0, y: 18 }, whileInView: { opacity: 1, y: 0 }, viewport: { once: true, margin: '-60px' }, transition: { duration: 0.6, ease: [0.22, 1, 0.36, 1] as const } };

function BlockView({ b }: { b: Block }) {
  switch (b.type) {
    case 'p':
      return <motion.p className={b.lead ? 'lead' : ''} {...fade}><Rich text={b.text} /></motion.p>;
    case 'h':
      return <motion.h3 {...fade}>{b.text}</motion.h3>;
    case 'fig':
      return <motion.div className="breakout" {...fade}><FigureView fig={b.fig} /></motion.div>;
    case 'pull':
      return (
        <motion.aside className="pull" {...fade}>
          <b>{b.value}</b>
          <span><Rich text={b.text} /></span>
        </motion.aside>
      );
    case 'compare':
      return (
        <motion.div className="compare breakout" {...fade}>
          <h5>{b.title}</h5>
          <div className="cmp-grid">
            {b.items.map((it) => (
              <div key={it.label} className={`cmp ${it.tone ?? ''}`}>
                <span className="cmp-l">{it.label}</span>
                <b>{it.value}</b>
                {it.sub && <span className="cmp-s">{it.sub}</span>}
              </div>
            ))}
          </div>
        </motion.div>
      );
  }
}

export function StoryView({ story, topic, params, onParams, onShare, onTopic }: { story: Story; topic: Topic; params: Record<string, string>; onParams: (p: Record<string, string>) => void; onShare: (mode: 'image' | 'video') => void; onTopic: (id: string) => void }) {
  const calls = story.sources.reduce((s, x) => s + x.calls, 0);
  const when = new Date(story.generatedAt);
  const csv = () => {
    const blob = new Blob([toCsv(story.table)], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `market-story-${story.topic}.csv`;
    a.click();
  };
  const figCount = story.body.filter((b) => b.type === 'fig').length;

  return (
    <article className="story">
      <header className="story-head">
        <motion.div className="kicker" initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }}>
          <span className="k-no">{topic.number}</span> {story.kicker}
        </motion.div>
        <motion.h1 initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}>
          {plain(story.headline)}
        </motion.h1>
        <motion.p className="dek" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15, duration: 0.7 }}>
          <Rich text={story.dek} />
        </motion.p>
        <motion.div className="byline" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.3 }}>
          <span>Written by Market Story from <b>{calls}</b> live CoinGecko API calls</span>
          <span>{when.toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })} UTC</span>
          <a href="#method">Method ↓</a>
          <a href="#data">Data ↓</a>
        </motion.div>
        <div className="story-tools">
          <div className="params">
            {topic.params.map((pd) =>
              'options' in pd ? (
                <div key={pd.key} className="param">
                  <span>{pd.label}</span>
                  <div className="seg">
                    {pd.options.map((o) => (
                      <button key={o.value} className={(params[pd.key] ?? pd.default) === o.value ? 'on' : ''} onClick={() => onParams({ ...params, [pd.key]: o.value })}>
                        {o.label}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null,
            )}
          </div>
          <div className="tool-btns">
            <button className="btn primary" onClick={() => onShare('image')}>Share graphic</button>
            <button className="btn" onClick={() => onShare('video')}><span className="rec" />Export video</button>
            <button className="btn ghost" onClick={csv}>CSV</button>
          </div>
        </div>
      </header>

      <motion.section className="keystats" initial="h" animate="v" variants={{ v: { transition: { staggerChildren: 0.07, delayChildren: 0.3 } } }}>
        {story.keyStats.map((k) => (
          <motion.div key={k.label} className={`ks ${k.tone ?? ''}`} variants={{ h: { opacity: 0, y: 14 }, v: { opacity: 1, y: 0 } }}>
            <b>{k.value}</b>
            <span>{k.label}</span>
          </motion.div>
        ))}
      </motion.section>

      <div className="story-grid">
        <aside className="rail">
          <div className="rail-in">
            <span className="eyebrow">In this story</span>
            <ol>
              {story.body.filter((b) => b.type === 'fig').map((b) => b.type === 'fig' && (
                <li key={b.fig.id}><a href={`#${b.fig.id}`} onClick={(e) => { e.preventDefault(); document.getElementById(b.fig.id)?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }}><span>Fig. {b.fig.id.replace(/\D/g, '')}</span>{b.fig.title}</a></li>
              ))}
            </ol>
            <p className="rail-note"><span className="num">Underlined</span> figures were computed from CoinGecko data when this story was generated. Nothing here is written by hand or by an AI model.</p>
          </div>
        </aside>
        <div className="body">
          {story.body.map((b, i) => <BlockView key={i} b={b} />)}

          <motion.section className="observations" {...fade}>
            <h3>What the data shows</h3>
            <ol>
              {story.observations.map((o, i) => (
                <li key={i}>
                  <Rich text={o.text} />
                  {o.fig && (
                    <a className="ref" href={`#${o.fig}`} onClick={(e) => { e.preventDefault(); document.getElementById(o.fig!)?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }}>
                      Fig. {o.fig.replace(/\D/g, '')}
                    </a>
                  )}
                </li>
              ))}
            </ol>
          </motion.section>

          <motion.section className="method" id="method" {...fade}>
            <h3>Methodology</h3>
            <ul>{story.method.map((m, i) => <li key={i}>{m}</li>)}</ul>
            <h4>Limits of this analysis</h4>
            <ul className="caveats">{story.caveats.map((m, i) => <li key={i}>{m}</li>)}</ul>
            <h4>Sources</h4>
            <table className="sources">
              <tbody>
                {story.sources.map((s) => (
                  <tr key={s.endpoint}><td><code>{s.endpoint}</code></td><td className="r">{s.calls} call{s.calls === 1 ? '' : 's'}</td></tr>
                ))}
                {story.topic === 'wallet' && <tr><td><code>Solana RPC · getBalance, getTokenAccountsByOwner</code></td><td className="r">3 calls</td></tr>}
              </tbody>
            </table>
            <p className="attrib">
              Market and onchain data provided by <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">CoinGecko</a>. {figCount} figures, {story.table.rows.length.toLocaleString('en-US')} data rows.
            </p>
          </motion.section>

          <section className="data" id="data">
            <DataTable table={story.table} onCsv={csv} />
          </section>
        </div>
      </div>

      <section className="more">
        <span className="eyebrow">More stories</span>
        <div className="more-grid">
          {TOPICS.filter((t) => t.id !== story.topic).map((t) => (
            <button key={t.id} className="more-card" onClick={() => onTopic(t.id)}>
              <span className="mc-no">{t.number}</span>
              <span className="mc-k">{t.kicker}</span>
              <span className="mc-q">{t.question}</span>
            </button>
          ))}
        </div>
      </section>
    </article>
  );
}
