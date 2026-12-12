// Captures real product footage from the live app for the promo / demo video.
// Usage: node promo/capture.mjs [appUrl]   (default https://market-story.vercel.app)
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';

const APP = (process.argv[2] || 'https://market-story.vercel.app').replace(/\/$/, '');
const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const OUT = path.resolve('promo/footage');
for (const d of ['press', 'scroll', 'heads', 'figs', 'share']) fs.mkdirSync(path.join(OUT, d), { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pad = (i) => String(i).padStart(4, '0');

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--hide-scrollbars'] });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1.5 });
await page.evaluateOnNewDocument(() => localStorage.setItem('ms-theme', 'light'));
const shot = (p) => page.screenshot({ path: path.join(OUT, p), type: 'jpeg', quality: 90 });
const noSmooth = () => page.addStyleTag({ content: 'html{scroll-behavior:auto!important}' });
const scrollToEl = (sel, off = 110) => page.evaluate((sel, off) => { const el = document.querySelector(sel); scrollTo(0, el.getBoundingClientRect().top + scrollY - off); }, sel, off);
const story = async (hash) => {
  await page.goto('about:blank');
  await page.goto(`${APP}/${hash}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.story h1', { timeout: 150000 });
  await noSmooth();
  await sleep(1800);
};
const meta = {};
const ONLY_OTHERS = process.env.ONLY_OTHERS === '1'; // re-run step 5 only, reading the launch numbers again
if (!ONLY_OTHERS) {

// 1) front page
await page.goto(APP + '/', { waitUntil: 'networkidle0' });
await sleep(2600);
await shot('home.jpg');
await noSmooth();
await scrollToEl('.generator', 30);
await sleep(1800);
await shot('home-topics.jpg');

// 2) the press room while the launch study is being written
await page.goto(`${APP}/#/story/launches?age=7`, { waitUntil: 'domcontentloaded' });
const t0 = Date.now();
let i = 0;
for (;;) {
  if (await page.$('.story h1')) break;
  await shot(`press/${pad(i++)}.jpg`);
  await sleep(250);
  if (Date.now() - t0 > 150000) throw new Error('launch story timed out');
}
meta.pressFrames = i;
meta.pressSeconds = (Date.now() - t0) / 1000;
await noSmooth();
await sleep(2200);

// 3) scroll through the finished story (scroll-triggered chart animations play as we go)
meta.launches = await page.evaluate(() => ({ h1: document.querySelector('.story h1').textContent, dek: document.querySelector('.dek').textContent, calls: document.querySelector('.byline b')?.textContent, stats: [...document.querySelectorAll('.ks')].map((k) => k.textContent) }));
const target = await page.evaluate(() => { const el = document.getElementById('fig3'); return el.getBoundingClientRect().bottom + scrollY - innerHeight + 60; });
const steps = 240;
for (let k = 0; k < steps; k++) {
  const e = k / (steps - 1);
  const y = target * (e < 0.5 ? 2 * e * e : 1 - Math.pow(-2 * e + 2, 2) / 2);
  await page.evaluate((y) => scrollTo(0, y), y);
  await sleep(55);
  await shot(`scroll/${pad(k)}.jpg`);
}
await scrollToEl('#fig1');
await sleep(2500);
await shot('launch-fig1.jpg');
await scrollToEl('#fig3');
await sleep(2500);
await shot('launch-fig3.jpg');
await scrollToEl('#method', 60);
await sleep(1500);
await shot('method.jpg');
await scrollToEl('.sources', 140);
await sleep(800);
await shot('sources.jpg');
await scrollToEl('#data', 60);
await sleep(1200);
await shot('table.jpg');

// 4) the video export dialog, plus two real exports saved to disk
const saved = {};
await page.exposeFunction('__save', (name, b64) => { fs.writeFileSync(path.join(OUT, 'share', name), Buffer.from(b64, 'base64')); saved[name] = true; });
await page.evaluate(() => {
  const orig = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (this.download) {
      fetch(this.href).then((r) => r.arrayBuffer()).then((buf) => {
        let s = ''; const u = new Uint8Array(buf);
        for (let j = 0; j < u.length; j += 0x8000) s += String.fromCharCode(...u.subarray(j, j + 0x8000));
        window.__save(this.download, btoa(s));
      });
      return;
    }
    return orig.call(this);
  };
});
await page.evaluate(() => scrollTo(0, 0));
await sleep(600);
const clickText = (sel, text) => page.evaluate((sel, text) => [...document.querySelectorAll(sel)].find((b) => b.textContent.trim() === text)?.click(), sel, text);
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.includes('Export video')).click());
await sleep(5200);
await shot('share/modal-chart.jpg');
await sleep(4400);
await shot('share/modal-obs.jpg');
for (const fmt of ['16:9', '9:16']) {
  await clickText('.modal .seg button', fmt);
  await sleep(400);
  await clickText('.modal button', 'Export video');
  await sleep(700);
  if (fmt === '16:9') await shot('share/modal-rendering.jpg');
  const name = `market-story-launches-${fmt.replace(':', 'x')}.mp4`;
  const s0 = Date.now();
  while (!saved[name] && Date.now() - s0 < 60000) await sleep(200);
}
await clickText('.modal .seg button', 'Image');
await sleep(1200);
await shot('share/modal-image.jpg');

} else {
  await story('#/story/launches?age=7');
  meta.launches = await page.evaluate(() => ({ h1: document.querySelector('.story h1').textContent, dek: document.querySelector('.dek').textContent, calls: document.querySelector('.byline b')?.textContent, stats: [...document.querySelectorAll('.ks')].map((k) => k.textContent) }));
  meta.pressFrames = fs.readdirSync(path.join(OUT, 'press')).length;
}

// 5) the other five stories: headline and first figure
const others = [['memes', '#/story/memes?top=100'], ['narratives', '#/story/narratives?window=30'], ['stocks', '#/story/stocks?n=12'], ['correction', '#/story/correction?n=60'], ['wallet', '#/story/wallet?address=86xCnPeV69n6t3DnyGvkKobf9FdN2H9oiVDdaMpo2MMY']];
meta.heads = {};
for (const [id, hash] of others) {
  await story(hash);
  meta.heads[id] = await page.evaluate(() => ({ h1: document.querySelector('.story h1').textContent, kicker: document.querySelector('.kicker').textContent, calls: document.querySelector('.byline b')?.textContent }));
  await page.evaluate(() => scrollTo(0, 0));
  await sleep(500);
  await shot(`heads/${id}.jpg`);
  await scrollToEl('.fig');
  await sleep(2600);
  await shot(`figs/${id}.jpg`);
}

fs.writeFileSync(path.join(OUT, 'meta.json'), JSON.stringify(meta, null, 2));
await browser.close();
console.log(JSON.stringify(meta, null, 2));
