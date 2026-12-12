// Voice-over: synthesizes each line of promo/script.json with macOS `say`, measures it, and lays
// the lines on a timeline. Scenes (promo/scene.html) and music (promo/soundtrack.mjs) follow it.
// Usage: node promo/vo.mjs   → promo/vo/*.wav, promo/vo/voice.wav, promo/vo/timeline.json
// VOICE=Samantha node promo/vo.mjs to change the macOS voice, or TTS=kokoro KVOICE=bf_emma for the neural Kokoro voice (used for the demo).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const VOICE = process.env.VOICE || 'Daniel';
const RATE = Number(process.env.RATE || 178);
const DIR = path.resolve('promo/vo');
fs.rmSync(DIR, { recursive: true, force: true });
fs.mkdirSync(DIR, { recursive: true });
const script = JSON.parse(fs.readFileSync('promo/script.json', 'utf8'));

const dur = (f) => Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]).toString().trim());
let t = script.lead ?? 1.0;
const cues = [];
for (const [i, c] of script.cues.entries()) {
  t += c.gap ?? 0.35;
  const aiff = path.join(DIR, `${String(i).padStart(2, '0')}-${c.id}.aiff`);
  const wav = aiff.replace('.aiff', '.wav');
  if (process.env.TTS === 'kokoro') execFileSync('node', [path.resolve('promo/kokoro.mjs'), aiff.replace('.aiff', '.k.wav'), process.env.KVOICE || 'af_heart', c.text]), fs.renameSync(aiff.replace('.aiff', '.k.wav'), aiff);
  else execFileSync('say', ['-v', VOICE, '-r', String(c.rate ?? RATE), '-o', aiff, c.text]);
  // trim synthesis silence at both ends, 48 kHz mono
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', aiff, '-af', 'silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse', '-ar', '48000', '-ac', '1', wav]);
  fs.rmSync(aiff);
  const d = dur(wav);
  cues.push({ id: c.id, scene: c.scene, start: +t.toFixed(3), dur: +d.toFixed(3), text: c.text });
  t += d;
}
const total = +(t + (script.tail ?? 4.5)).toFixed(3);

// one voice track: each line placed at its start time
const inputs = cues.flatMap((c, i) => ['-i', path.join(DIR, `${String(i).padStart(2, '0')}-${c.id}.wav`)]);
const filters = cues.map((c, i) => `[${i}:a]adelay=${Math.round(c.start * 1000)}|${Math.round(c.start * 1000)}[d${i}]`).join(';');
const mix = cues.map((_, i) => `[d${i}]`).join('') + `amix=inputs=${cues.length}:normalize=0,apad=whole_dur=${total},atrim=0:${total}[v]`;
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...inputs, '-filter_complex', `${filters};${mix}`, '-map', '[v]', '-ar', '48000', '-ac', '1', path.join(DIR, 'voice.wav')]);

fs.writeFileSync(path.join(DIR, 'timeline.json'), JSON.stringify({ voice: process.env.TTS === 'kokoro' ? `kokoro:${process.env.KVOICE || 'af_heart'}` : VOICE, total, cues }, null, 2));
console.log(`voice ${process.env.TTS === "kokoro" ? "kokoro:" + (process.env.KVOICE || "af_heart") : VOICE}, ${cues.length} lines, total ${total}s`);
for (const c of cues) console.log(`${c.start.toFixed(2).padStart(6)}  +${c.dur.toFixed(2)}  ${c.id}`);
