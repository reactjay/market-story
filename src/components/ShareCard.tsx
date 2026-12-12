import { useRef, useState } from 'react';
import { motion } from 'motion/react';
import { toPng } from 'html-to-image';
import type { Story, Figure } from '../stories/types';
import { FigureView } from './Charts';
import { LogoMark, Wordmark } from './Logo';
import { plain } from './RichText';

const SITE = 'market-story.vercel.app';

function findFig(story: Story, id: string): Figure | undefined {
  for (const b of story.body) if (b.type === 'fig' && b.fig.id === id) return b.fig;
  return undefined;
}

/** The 1200×675 graphic: built from the same story data, exported as PNG for X, Telegram or a newsletter. */
export function Card({ story, figId, theme }: { story: Story; figId: string; theme: 'light' | 'dark' }) {
  const fig = findFig(story, figId);
  return (
    <div className="card" data-theme={theme}>
      <div className="card-top">
        <span className="card-brand"><LogoMark size={30} animate={false} /><Wordmark /></span>
        <span className="card-kicker">{story.kicker}</span>
      </div>
      <div className="card-main">
        <div className="card-left">
          <h2>{plain(story.headline)}</h2>
          <div className="card-stat">
            <b>{story.share.value}</b>
            <span>{story.share.label}</span>
          </div>
        </div>
        <div className="card-fig">{fig && <FigureView fig={fig} compact numbered={false} />}</div>
      </div>
      <div className="card-foot">
        <span>Data: CoinGecko API · generated {new Date(story.generatedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })}</span>
        <span>{SITE}</span>
      </div>
    </div>
  );
}

export function ShareModal({ story, link, onClose, theme }: { story: Story; link: string; onClose: () => void; theme: 'light' | 'dark' }) {
  const figs = story.body.flatMap((b) => (b.type === 'fig' ? [b.fig] : []));
  const [figId, setFigId] = useState(story.share.fig);
  const [cardTheme, setCardTheme] = useState<'light' | 'dark'>(theme);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState('');
  const ref = useRef<HTMLDivElement>(null);

  async function download() {
    if (!ref.current) return;
    setBusy(true);
    try {
      const url = await toPng(ref.current.firstElementChild as HTMLElement, { pixelRatio: 2, cacheBust: true, width: 1200, height: 675 });
      const a = document.createElement('a');
      a.href = url;
      a.download = `market-story-${story.topic}.png`;
      a.click();
    } finally {
      setBusy(false);
    }
  }
  const copy = async (text: string, what: string) => {
    await navigator.clipboard.writeText(text);
    setCopied(what);
    setTimeout(() => setCopied(''), 1600);
  };
  const tweet = `${plain(story.headline)}\n\n${story.share.value} ${story.share.label}.\n\nGenerated from @coingecko data with Market Story:`;
  const embedSrc = link.replace('#/story/', '#/embed/') + `&fig=${figId}`;
  const embed = `<iframe src="${embedSrc}" width="100%" height="480" style="border:0" loading="lazy" title="${plain(story.headline).replace(/"/g, '')}"></iframe>`;

  return (
    <motion.div className="modal-back" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <motion.div className="modal" initial={{ y: 24, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 24, opacity: 0 }} transition={{ type: 'spring', stiffness: 320, damping: 30 }}>
        <div className="modal-head">
          <div>
            <span className="eyebrow">Share this story</span>
            <h3>Graphic, link or live embed</h3>
          </div>
          <button className="x" onClick={onClose} aria-label="Close">×</button>
        </div>
        <div className="card-preview">
          <div className="card-scale" ref={ref}>
            <Card story={story} figId={figId} theme={cardTheme} />
          </div>
        </div>
        <div className="share-ctl">
          <label>
            Chart
            <select value={figId} onChange={(e) => setFigId(e.target.value)}>
              {figs.map((f) => (
                <option key={f.id} value={f.id}>Fig. {f.id.replace(/\D/g, '')} · {f.title}</option>
              ))}
            </select>
          </label>
          <div className="seg">
            {(['light', 'dark'] as const).map((t) => (
              <button key={t} className={cardTheme === t ? 'on' : ''} onClick={() => setCardTheme(t)}>{t === 'light' ? 'Paper' : 'Ink'}</button>
            ))}
          </div>
        </div>
        <div className="share-actions">
          <button className="btn primary" onClick={download} disabled={busy}>{busy ? 'Rendering…' : 'Download PNG'}</button>
          <a className="btn" href={`https://x.com/intent/post?text=${encodeURIComponent(tweet)}&url=${encodeURIComponent(link)}`} target="_blank" rel="noreferrer">Post on X</a>
          <button className="btn ghost" onClick={() => copy(link, 'link')}>{copied === 'link' ? 'Copied ✓' : 'Copy link'}</button>
          <button className="btn ghost" onClick={() => copy(embed, 'embed')}>{copied === 'embed' ? 'Copied ✓' : 'Copy embed code'}</button>
        </div>
        <p className="share-note">The link and the embed regenerate from live CoinGecko data when opened, so the chart stays current after you publish it.</p>
      </motion.div>
    </motion.div>
  );
}
