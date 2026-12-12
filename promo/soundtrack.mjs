// Original music bed for the Market Story promo, synthesized from scratch (no samples, no licensed music).
// Follows the voice timeline (promo/vo/timeline.json) so hits land on scene changes.
// Usage: node promo/soundtrack.mjs  →  promo/out/music.wav (48 kHz stereo, 16-bit)
import fs from 'node:fs';
import path from 'node:path';

const TL = JSON.parse(fs.readFileSync('promo/vo/timeline.json', 'utf8'));
const SR = 48000;
const DUR = TL.total;
const N = Math.ceil(SR * DUR);
const L = new Float32Array(N), R = new Float32Array(N);       // dry master
const ML = new Float32Array(N), MR = new Float32Array(N);     // music bus (gets ducked by the kick)
const VL = new Float32Array(N), VR = new Float32Array(N);     // reverb send

// scene starts, computed exactly as promo/scene.html does
const ORDER = ['hook', 'hook2', 'logo', 'home', 'press', 'story', 'method', 'sources', 'six', 'share', 'built', 'outro'];
const SC = {};
ORDER.forEach((s, i) => { SC[s] = i === 0 ? 0 : Math.min(...TL.cues.filter((c) => c.scene === s).map((c) => c.start)) - 0.45; });
const cue = (id) => TL.cues.find((c) => c.id === id);
const BPM = 96, BEAT = 60 / BPM, BAR = BEAT * 4;
const GROOVE = SC.logo + 0.45;          // the pulse starts when the logo lands
const OUTRO = SC.outro;

// ---------- helpers ----------
let seed = 1234567;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296) * 2 - 1;
const midi = (m) => 440 * Math.pow(2, (m - 69) / 12);
const idx = (t) => Math.round(t * SR);
const pan = (p) => [Math.cos((p + 1) * Math.PI / 4), Math.sin((p + 1) * Math.PI / 4)];
function put(bufL, bufR, i, v, p = 0) { if (i < 0 || i >= N) return; const [a, b] = pan(p); bufL[i] += v * a; bufR[i] += v * b; }

// Chamberlin state-variable filter
function svf() { let lo = 0, bp = 0; return (x, fc, q = 0.7) => { const f = 2 * Math.sin(Math.PI * Math.min(fc, SR / 6) / SR); const hp = x - lo - q * bp; bp += f * hp; lo += f * bp; return { lo, bp, hp }; }; }

// ---------- instruments ----------
function kick(t0, amp = 0.9, len = 0.42) {
  const n = idx(len); let ph = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const f = 44 + 120 * Math.exp(-t / 0.045);
    ph += 2 * Math.PI * f / SR;
    const env = Math.exp(-t / (len * 0.38));
    const click = i < 90 ? rnd() * 0.35 * (1 - i / 90) : 0;
    put(L, R, idx(t0) + i, (Math.sin(ph) * env + click) * amp);
  }
}
function hat(t0, amp = 0.12, p = 0.25, len = 0.05) {
  const f = svf(); const n = idx(len);
  for (let i = 0; i < n; i++) { const { hp } = f(rnd(), 7000, 0.5); put(L, R, idx(t0) + i, hp * Math.exp(-i / SR / (len * 0.3)) * amp, p); }
}
function clap(t0, amp = 0.32) {
  const f = svf(); const n = idx(0.25);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const bursts = t < 0.03 ? (Math.floor(t / 0.01) % 2 === 0 ? 1 : 0.3) : 1;
    const { bp } = f(rnd(), 1400, 0.9);
    const v = bp * bursts * Math.exp(-t / 0.07) * amp;
    put(L, R, idx(t0) + i, v); put(VL, VR, idx(t0) + i, v * 0.5);
  }
}
function tone(t0, freq, len, { amp = 0.2, p = 0, decay = 0.4, attack = 0.004, harm = 0.25, send = 0.4, bus = 'dry', glide = 0 } = {}) {
  const n = idx(len); let ph = 0, ph2 = 0;
  const [bl, br] = bus === 'music' ? [ML, MR] : [L, R];
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const f = freq * Math.pow(2, glide * t / len);
    ph += 2 * Math.PI * f / SR; ph2 += 2 * Math.PI * f * 3 / SR;
    const env = Math.min(1, t / attack) * Math.exp(-t / decay) * (i > n - 200 ? (n - i) / 200 : 1);
    const v = (Math.sin(ph) + harm * Math.sin(ph2) * Math.exp(-t / (decay * 0.3))) * env * amp;
    put(bl, br, idx(t0) + i, v, p); put(VL, VR, idx(t0) + i, v * send, p);
  }
}
// detuned saw stack through a low-pass, for the pad and bass
function sawVoice(t0, freq, len, { amp = 0.05, cutoff = 900, cutoffEnd, attack = 0.6, release = 0.8, detune = 0.006, p = 0, send = 0.6, q = 0.4 } = {}) {
  const n = idx(len + release); const f1 = svf(), f2 = svf();
  const phs = [0, 0, 0];
  const dets = [1 - detune, 1, 1 + detune];
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    let s = 0;
    for (let k = 0; k < 3; k++) { phs[k] = (phs[k] + freq * dets[k] / SR) % 1; s += phs[k] * 2 - 1; }
    s /= 3;
    const fc = cutoffEnd ? cutoff + (cutoffEnd - cutoff) * Math.min(1, t / len) : cutoff;
    const y = f2(f1(s, fc, q).lo, fc, q).lo;
    const env = Math.min(1, t / attack) * (t > len ? Math.exp(-(t - len) / (release * 0.35)) : 1);
    put(ML, MR, idx(t0) + i, y * env * amp, p); put(VL, VR, idx(t0) + i, y * env * amp * send, p);
  }
}
function noiseSweep(t0, len, { from = 300, to = 6000, amp = 0.25, q = 0.6, shape = 'hann', p0 = -0.6, p1 = 0.6, send = 0.3 } = {}) {
  const f = svf(); const n = idx(len);
  for (let i = 0; i < n; i++) {
    const k = i / n;
    const fc = from * Math.pow(to / from, k);
    const { bp } = f(rnd(), fc, q);
    const env = shape === 'rise' ? Math.pow(k, 2.2) : Math.sin(Math.PI * k) ** 2;
    const v = bp * env * amp;
    put(L, R, idx(t0) + i, v, p0 + (p1 - p0) * k); put(VL, VR, idx(t0) + i, v * send);
  }
}
const whoosh = (tCut, amp = 0.22) => noiseSweep(tCut - 0.32, 0.55, { from: 400, to: 5000, amp, q: 0.5 });
function impact(t0, amp = 1) {
  kick(t0, 1.0 * amp, 0.7);
  tone(t0, 41.2, 1.8, { amp: 0.45 * amp, decay: 0.7, harm: 0, send: 0.1 });       // sub E1
  const f = svf(); const n = idx(1.2);
  for (let i = 0; i < n; i++) { const t = i / SR; const { lo } = f(rnd(), 2400 * Math.exp(-t / 0.3) + 120, 0.6); const v = lo * Math.exp(-t / 0.28) * 0.5 * amp; put(L, R, idx(t0) + i, v, rnd() * 0.3); put(VL, VR, idx(t0) + i, v * 0.8); }
}
const click = (t0, amp = 0.09, p = 0) => { const f = svf(); for (let i = 0; i < idx(0.018); i++) { const { bp } = f(rnd(), 3200, 0.5); put(L, R, idx(t0) + i, bp * Math.exp(-i / SR / 0.004) * amp, p); } };
const pop = (t0, freq = 880, amp = 0.22, p = 0) => tone(t0, freq, 0.35, { amp, decay: 0.09, glide: 0.6, harm: 0.1, send: 0.35, p });

// ---------- arrangement ----------
const CH = { Dm: [62, 65, 69], Bb: [58, 62, 65], F: [57, 60, 65], C: [55, 60, 64] };
const ROOT = { Dm: 38, Bb: 34, F: 41, C: 36 };
const LOOP = ['Dm', 'Bb', 'F', 'C'];
const calm = (t) => t >= SC.method - 0.2 && t < SC.sources;     // breakdown under "nothing is invented"

// hook: dark, filtered D minor bed with a heartbeat sub
for (const m of CH.Dm) sawVoice(0, midi(m - 12), GROOVE - 0.2, { amp: 0.06, cutoff: 240, cutoffEnd: 1300, attack: 1.6, release: 0.4, p: (m % 3 - 1) * 0.5 });
sawVoice(0, midi(26), GROOVE - 0.2, { amp: 0.06, cutoff: 150, attack: 1.0, release: 0.3, detune: 0.002, send: 0 });
for (let t = 0.4; t < 2.2; t += 0.06) click(t, 0.03 + 0.03 * (t / 2.2), 0.2);          // number counting up
for (let t = 0.5; t < SC.hook2; t += BEAT * 2) { kick(t, 0.22, 0.5); }                   // heartbeat
for (const id of ['h2a', 'h2b', 'h2c']) tone(cue(id).start - 0.05, midi(id === 'h2c' ? 74 : 69), 1.4, { amp: id === 'h2c' ? 0.13 : 0.08, decay: 0.6, harm: 0.3, send: 0.6, p: id === 'h2b' ? 0.3 : -0.3 });
noiseSweep(SC.logo - 1.6, 1.6, { from: 200, to: 9000, amp: 0.16, shape: 'rise', q: 0.35 });

// logo lands
impact(GROOVE - 0.05, 0.8);
tone(GROOVE + 0.5, midi(86), 2.4, { amp: 0.1, decay: 1.0, harm: 0.4, send: 0.9, p: 0.4 });

// groove
const kicks = [];
for (let b = 0, t = GROOVE; t < OUTRO - 0.01; b++, t = GROOVE + b * BEAT) {
  const bar = Math.floor(b / 4), beat = b % 4;
  const ch = LOOP[bar % 4];
  const quiet = calm(t);
  if (!quiet && (beat === 0 || beat === 2) && b > 0) { kick(t, 0.42); kicks.push(t); }
  if (!quiet) hat(t + BEAT / 2, 0.06, 0.3);
  if (!quiet && t > SC.home) hat(t + BEAT * 0.75, 0.03, -0.3);
  if (!quiet && beat === 2 && t > SC.press) clap(t, 0.12);
  if (beat === 0) {
    const len = Math.min(BAR, OUTRO - t);
    for (const m of CH[ch]) sawVoice(t, midi(m - 12), len - 0.05, { amp: quiet ? 0.04 : 0.03, cutoff: quiet ? 900 : 1200, attack: 0.4, release: 0.7, p: (m % 3 - 1) * 0.6 });
    if (!quiet) for (let q = 0; q < 4 && t + q * BEAT < OUTRO; q++) sawVoice(t + q * BEAT, midi(ROOT[ch] - 12), BEAT - 0.08, { amp: 0.06, cutoff: 420, attack: 0.006, release: 0.06, detune: 0.003, send: 0, q: 0.6 });
  }
  // eighth-note pluck arpeggio, sparser in the breakdown
  for (let e = 0; e < 2; e++) {
    const tt = t + e * BEAT / 2;
    if (tt >= OUTRO || (quiet && e === 1)) continue;
    const notes = CH[ch].concat(CH[ch].map((n) => n + 12));
    tone(tt, midi(notes[(b * 2 + e) % notes.length]), 0.45, { amp: quiet ? 0.035 : 0.028, decay: 0.16, harm: 0.15, send: 0.55, p: ((b * 2 + e) % 5 - 2) * 0.25 });
  }
}

// scene changes
for (const s of ORDER.slice(3)) if (s !== 'outro') whoosh(SC[s] + 0.1, 0.12);
// live data being fetched
let k = 0;
for (let t = SC.press + 0.6; t < SC.story - 0.4; t += 0.07 + 0.06 * Math.abs(Math.sin(k++ * 12.9898))) click(t, 0.025 + 0.02 * Math.abs(Math.sin(k * 3.1)), Math.sin(k) * 0.6);
// the six stories arrive
const list = cue('sixList');
for (let i = 0; i < 6; i++) pop(list.start - 0.2 + (i / 6) * list.dur * 0.97, midi([74, 77, 81, 79, 84, 86][i]), 0.12, -0.5 + i * 0.2);
// motion video: rising arpeggio
for (let i = 0; i < 6; i++) tone(SC.share + 5.0 + i * 0.1, midi([62, 65, 69, 74, 77, 81][i]), 0.6, { amp: 0.05, decay: 0.25, send: 0.7, p: -0.5 + i * 0.2 });

// outro
noiseSweep(OUTRO - 1.4, 1.4, { from: 200, to: 10000, amp: 0.14, shape: 'rise', q: 0.35 });
impact(OUTRO + 0.4, 0.85);
for (const m of [38, 50, 57, 62, 65, 69, 74]) sawVoice(OUTRO + 0.4, midi(m), DUR - OUTRO - 1.6, { amp: 0.03, cutoff: 2000, cutoffEnd: 500, attack: 0.02, release: 1.4, p: (m % 5 - 2) * 0.3, send: 0.9 });
tone(OUTRO + 0.9, midi(86), 3.0, { amp: 0.09, decay: 1.2, harm: 0.4, send: 0.9, p: 0.4 });
const urlAt = OUTRO + 2.2;
for (let c = 0; c < 23; c++) click(urlAt + c * (0.9 / 23), 0.06, (c / 23 - 0.5) * 0.6);

// ---------- mix ----------
// sidechain the music bus to the kick for the pumping feel
for (let i = 0; i < N; i++) {
  const t = i / SR;
  let duck = 1;
  for (let k = kicks.length - 1; k >= 0; k--) { const d = t - kicks[k]; if (d >= 0) { duck = 1 - 0.55 * Math.exp(-d / 0.11); break; } }
  L[i] += ML[i] * duck; R[i] += MR[i] * duck;
}
// Schroeder reverb on the send bus
function reverb(inp, combs, aps) {
  const out = new Float32Array(N);
  for (const [d, g] of combs) { const buf = new Float32Array(d); let j = 0, lp = 0; for (let i = 0; i < N; i++) { const y = buf[j]; lp = y * 0.7 + lp * 0.3; buf[j] = inp[i] + lp * g; j = (j + 1) % d; out[i] += y; } }
  for (const [d, g] of aps) { const buf = new Float32Array(d); let j = 0; for (let i = 0; i < N; i++) { const b = buf[j]; const y = -out[i] * g + b; buf[j] = out[i] + b * g; j = (j + 1) % d; out[i] = y; } }
  return out;
}
const s = SR / 44100;
const RL = reverb(VL, [[1557, .84], [1617, .84], [1491, .84], [1422, .84]].map(([d, g]) => [Math.round(d * s), g]), [[225, .5], [556, .5]].map(([d, g]) => [Math.round(d * s), g]));
const RR = reverb(VR, [[1580, .84], [1640, .84], [1514, .84], [1445, .84]].map(([d, g]) => [Math.round(d * s), g]), [[248, .5], [579, .5]].map(([d, g]) => [Math.round(d * s), g]));
for (let i = 0; i < N; i++) { L[i] += RL[i] * 0.22; R[i] += RR[i] * 0.22; }

// gentle bus compression via soft clip, fades, normalize to -1 dBFS
let peak = 0;
for (let i = 0; i < N; i++) {
  const t = i / SR;
  const fade = Math.min(1, t / 0.05) * Math.min(1, (DUR - t) / 1.2);
  L[i] = Math.tanh(L[i] * 1.2) * fade; R[i] = Math.tanh(R[i] * 1.2) * fade;
  peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
}
const g = 0.89 / peak;

// ---------- write WAV ----------
const data = Buffer.alloc(N * 4);
for (let i = 0; i < N; i++) {
  data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, L[i] * g)) * 32767), i * 4);
  data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, R[i] * g)) * 32767), i * 4 + 2);
}
const h = Buffer.alloc(44);
h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVE', 8); h.write('fmt ', 12);
h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(2, 22); h.writeUInt32LE(SR, 24);
h.writeUInt32LE(SR * 4, 28); h.writeUInt16LE(4, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(data.length, 40);
const out = path.resolve('promo/out/music.wav');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, Buffer.concat([h, data]));
console.log('wrote', out);
