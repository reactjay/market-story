import { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { toPng } from 'html-to-image';
import type { Story, Figure } from '../stories/types';
import { FigureView } from './Charts';
import { LogoMark, Wordmark } from './Logo';
import { plain } from './RichText';
import { createReel, loadReelFonts, FORMATS, DURATION, type Format } from '../video/reel';
import { exportReel } from '../video/export';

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

function ReelPreview({ story, figId, theme, format }: { story: Story; figId: string; theme: 'light' | 'dark'; format: Format }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const reel = createReel(story, figId, theme, format);
    const c = ref.current!;
    c.width = reel.W;
    c.height = reel.H;
    const ctx = c.getContext('2d')!;
    let raf = 0, alive = true;
    const t0 = performance.now();
    loadReelFonts().then(() => {
      const tick = () => {
        if (!alive) return;
        reel.draw(ctx, ((performance.now() - t0) / 1000) % (reel.duration + 1));
        raf = requestAnimationFrame(tick);
      };
      tick();
    });
    return () => { alive = false; cancelAnimationFrame(raf); };
  }, [story, figId, theme, format]);
  return <canvas ref={ref} className={`reel-canvas ${format}`} />;
}

export function ShareModal({ story, link, onClose, theme, initialMode = 'image' }: { story: Story; link: string; onClose: () => void; theme: 'light' | 'dark'; initialMode?: 'image' | 'video' }) {
  const figs = story.body.flatMap((b) => (b.type === 'fig' ? [b.fig] : []));
  const [mode, setMode] = useState<'image' | 'video'>(initialMode);
  const [figId, setFigId] = useState(story.share.fig);
  const [cardTheme, setCardTheme] = useState<'light' | 'dark'>(theme);
  const [format, setFormat] = useState<Format>('landscape');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [vErr, setVErr] = useState('');
  const [copied, setCopied] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  async function download() {
    if (!ref.current) return;
    setBusy(true);
    try {
      const url = await toPng(ref.current.firstElementChild as HTMLElement, { pixelRatio: 2, cacheBust: true, width: 1200, height: 675 });
      save(url, `market-story-${story.topic}.png`);
    } finally {
      setBusy(false);
    }
  }
  async function exportVideo() {
    setVErr('');
    setProgress(0);
    abort.current = new AbortController();
    try {
      const { blob, ext } = await exportReel(createReel(story, figId, cardTheme, format), setProgress, abort.current.signal);
      const url = URL.createObjectURL(blob);
      save(url, `market-story-${story.topic}-${FORMATS[format].label.replace(':', 'x')}.${ext}`);
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setVErr((e as Error).message || 'Video export failed.');
    } finally {
      setProgress(null);
    }
  }
  const save = (url: string, name: string) => {
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
  };
  const copy = async (text: string, what: string) => {
    await navigator.clipboard.writeText(text);
    setCopied(what);
    setTimeout(() => setCopied(''), 1600);
  };
  const tweet = `${plain(story.headline)}\n\n${story.share.value} ${story.share.label}.\n\nGenerated from @coingecko data with Market Story:`;
  const embedSrc = link.replace('#/story/', '#/embed/') + `&fig=${figId}`;
  const embed = `<iframe src="${embedSrc}" width="100%" height="480" style="border:0" loading="lazy" title="${plain(story.headline).replace(/"/g, '')}"></iframe>`;
  const F = FORMATS[format];

  return (
    <motion.div className="modal-back" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={(e) => e.target === e.currentTarget && progress === null && onClose()}>
      <motion.div className="modal" initial={{ y: 24, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 24, opacity: 0 }} transition={{ type: 'spring', stiffness: 320, damping: 30 }}>
        <div className="modal-head">
          <div>
            <span className="eyebrow">Share this story</span>
            <h3>{mode === 'image' ? 'Graphic, link or live embed' : 'Motion video, ready to post'}</h3>
          </div>
          <div className="modal-head-r">
            <div className="seg big">
              <button className={mode === 'image' ? 'on' : ''} onClick={() => setMode('image')} disabled={progress !== null}>Image</button>
              <button className={mode === 'video' ? 'on' : ''} onClick={() => setMode('video')} disabled={progress !== null}>Video</button>
            </div>
            <button className="x" onClick={onClose} aria-label="Close" disabled={progress !== null}>×</button>
          </div>
        </div>
        {mode === 'image' ? (
          <div className="card-preview">
            <div className="card-scale" ref={ref}>
              <Card story={story} figId={figId} theme={cardTheme} />
            </div>
          </div>
        ) : (
          <div className={`reel-preview ${format}`}>
            <ReelPreview story={story} figId={figId} theme={cardTheme} format={format} />
          </div>
        )}
        <div className="share-ctl">
          <label>
            Chart
            <select value={figId} onChange={(e) => setFigId(e.target.value)} disabled={progress !== null}>
              {figs.map((f) => (
                <option key={f.id} value={f.id}>Fig. {f.id.replace(/\D/g, '')} · {f.title}</option>
              ))}
            </select>
          </label>
          {mode === 'video' && (
            <div className="seg">
              {(Object.keys(FORMATS) as Format[]).map((k) => (
                <button key={k} className={format === k ? 'on' : ''} onClick={() => setFormat(k)} disabled={progress !== null} title={FORMATS[k].name}>{FORMATS[k].label}</button>
              ))}
            </div>
          )}
          <div className="seg">
            {(['light', 'dark'] as const).map((t) => (
              <button key={t} className={cardTheme === t ? 'on' : ''} onClick={() => setCardTheme(t)} disabled={progress !== null}>{t === 'light' ? 'Paper' : 'Ink'}</button>
            ))}
          </div>
        </div>
        {mode === 'image' ? (
          <>
            <div className="share-actions">
              <button className="btn primary" onClick={download} disabled={busy}>{busy ? 'Rendering…' : 'Download PNG'}</button>
              <a className="btn" href={`https://x.com/intent/post?text=${encodeURIComponent(tweet)}&url=${encodeURIComponent(link)}`} target="_blank" rel="noreferrer">Post on X</a>
              <button className="btn ghost" onClick={() => copy(link, 'link')}>{copied === 'link' ? 'Copied ✓' : 'Copy link'}</button>
              <button className="btn ghost" onClick={() => copy(embed, 'embed')}>{copied === 'embed' ? 'Copied ✓' : 'Copy embed code'}</button>
            </div>
            <p className="share-note">The link and the embed regenerate from live CoinGecko data when opened, so the chart stays current after you publish it.</p>
          </>
        ) : (
          <>
            <div className="share-actions">
              {progress === null ? (
                <button className="btn primary" onClick={exportVideo}>Export video</button>
              ) : (
                <>
                  <div className="export-bar" role="progressbar" aria-valuenow={Math.round(progress * 100)}>
                    <span style={{ width: `${progress * 100}%` }} />
                    <b>Rendering {Math.round(progress * 100)}%</b>
                  </div>
                  <button className="btn ghost" onClick={() => abort.current?.abort()}>Cancel</button>
                </>
              )}
              <a className="btn" href={`https://x.com/intent/post?text=${encodeURIComponent(tweet)}&url=${encodeURIComponent(link)}`} target="_blank" rel="noreferrer">Post on X</a>
            </div>
            {vErr && <p className="share-note err">{vErr}</p>}
            <p className="share-note">
              {F.W}×{F.H} MP4, {DURATION}s, 30 fps, silent (social feeds autoplay muted). Rendered in your browser from this story’s computed data: headline, key figure, animated chart, observations and source.
            </p>
          </>
        )}
      </motion.div>
    </motion.div>
  );
}
