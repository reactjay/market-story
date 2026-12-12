// Renders promo/scene.html frame by frame, mixes voice-over and music, encodes the MP4.
// Usage: node promo/vo.mjs && node promo/render.mjs [fps]   → promo/out/market-story-demo.mp4
// ONLY=3,12.5,40 node promo/render.mjs   renders just those seconds as JPEGs, for checking.
import puppeteer from 'puppeteer-core';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const FPS = Number(process.argv[2] || 30);
const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const FRAMES = path.resolve('promo/frames');
const OUT = path.resolve('promo/out');
const F = path.resolve('promo/footage');
fs.rmSync(FRAMES, { recursive: true, force: true });
fs.mkdirSync(FRAMES, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });

const TL = JSON.parse(fs.readFileSync('promo/vo/timeline.json', 'utf8'));
const META = JSON.parse(fs.readFileSync(path.join(F, 'meta.json'), 'utf8'));
const list = (d) => fs.readdirSync(path.join(F, d)).filter((f) => f.endsWith('.jpg')).sort().map((f) => `${d}/${f}`);
const SEQ = { press: list('press'), scroll: list('scroll'), reel9: list('reel9'), reel9Dur: list('reel9').length / 30, reel16: list('reel16'), reel16Dur: list('reel16').length / 30 };

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--allow-file-access-from-files', '--hide-scrollbars'] });
const page = await browser.newPage();
await page.setViewport({ width: 1920, height: 1080, deviceScaleFactor: 1 });
await page.evaluateOnNewDocument(`window.TL=${JSON.stringify(TL)};window.META=${JSON.stringify(META)};window.SEQ=${JSON.stringify(SEQ)};`);
page.on('pageerror', (e) => console.error('page error:', e.message));
await page.goto('file://' + path.resolve('promo/scene.html'), { waitUntil: 'load' });
await page.evaluate(() => window.__ready);
const duration = await page.evaluate(() => window.DURATION);
const only = process.env.ONLY ? process.env.ONLY.split(',').map(Number) : null;
const times = only ?? Array.from({ length: Math.round(duration * FPS) }, (_, i) => i / FPS);

for (let i = 0; i < times.length; i++) {
  await page.evaluate((t) => window.render(t), times[i]);
  await page.screenshot({ path: path.join(FRAMES, `${String(i).padStart(5, '0')}.jpg`), type: 'jpeg', quality: 93 });
  if (i % 300 === 0) process.stdout.write(`frame ${i}/${times.length}\n`);
}
await browser.close();

if (!only) {
  execFileSync('node', [path.resolve('promo/soundtrack.mjs')], { stdio: 'inherit' });
  const mp4 = path.join(OUT, 'market-story-demo.mp4');
  // voice: clean-up EQ and compression; music: ducked under the voice, then everything to -14 LUFS
  const fc = [
    '[1:a]highpass=f=85,equalizer=f=220:t=q:w=1.2:g=-2,equalizer=f=3200:t=q:w=1:g=3,acompressor=threshold=-22dB:ratio=3:attack=4:release=140:makeup=3,aformat=channel_layouts=stereo,asplit=2[v1][v2]',
    '[2:a]volume=0.55[m]',
    '[m][v1]sidechaincompress=threshold=0.02:ratio=6:attack=25:release=450[md]',
    '[md][v2]amix=inputs=2:normalize=0,loudnorm=I=-14:TP=-1.5:LRA=11[a]',
  ].join(';');
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', path.join(FRAMES, '%05d.jpg'),
    '-i', path.resolve('promo/vo/voice.wav'), '-i', path.join(OUT, 'music.wav'),
    '-filter_complex', fc, '-map', '0:v', '-map', '[a]',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '17', '-pix_fmt', 'yuv420p', '-profile:v', 'high',
    '-ar', '48000', '-c:a', 'aac', '-b:a', '256k', '-shortest', '-movflags', '+faststart', mp4]);
  console.log('wrote', mp4);
}
