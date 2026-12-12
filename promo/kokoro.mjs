// Kokoro-82M neural TTS (Apache-2.0), runs offline after the first model download.
// Usage: node promo/kokoro.mjs <out.wav> <voice> <text>
import { KokoroTTS } from 'kokoro-js';
const [out, voice, text] = process.argv.slice(2);
const tts = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', { dtype: 'q8', device: 'cpu' });
const audio = await tts.generate(text, { voice, speed: Number(process.env.SPEED || 1) });
await audio.save(out);
