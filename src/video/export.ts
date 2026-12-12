// Turns a Reel into a video file in the browser. Preferred path: WebCodecs (H.264) muxed to MP4,
// frame by frame, faster than real time and identical every run. Fallback: MediaRecorder on a
// canvas stream played in real time (WebM or MP4, whichever the browser records).
import { Muxer, ArrayBufferTarget } from 'mp4-muxer';
import type { Reel } from './reel';
import { loadReelFonts } from './reel';

export type Exported = { blob: Blob; ext: 'mp4' | 'webm' };
const FPS = 30;

async function pickCodec(W: number, H: number): Promise<VideoEncoderConfig | null> {
  if (typeof VideoEncoder === 'undefined') return null;
  for (const codec of ['avc1.640034', 'avc1.4d0034', 'avc1.42003e', 'avc1.640028']) {
    const cfg: VideoEncoderConfig = { codec, width: W, height: H, bitrate: 10_000_000, framerate: FPS, avc: { format: 'avc' } } as VideoEncoderConfig;
    try {
      const r = await VideoEncoder.isConfigSupported(cfg);
      if (r.supported) return cfg;
    } catch { /* try next */ }
  }
  return null;
}

export async function exportReel(reel: Reel, onProgress: (p: number) => void, signal?: AbortSignal): Promise<Exported> {
  await loadReelFonts();
  const canvas = document.createElement('canvas');
  canvas.width = reel.W;
  canvas.height = reel.H;
  const ctx = canvas.getContext('2d', { alpha: false })!;
  const cfg = await pickCodec(reel.W, reel.H);
  if (cfg) return encodeWebCodecs(reel, canvas, ctx, cfg, onProgress, signal);
  return recordRealtime(reel, canvas, ctx, onProgress, signal);
}

async function encodeWebCodecs(reel: Reel, canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D, cfg: VideoEncoderConfig, onProgress: (p: number) => void, signal?: AbortSignal): Promise<Exported> {
  const muxer = new Muxer({ target: new ArrayBufferTarget(), video: { codec: 'avc', width: reel.W, height: reel.H, frameRate: FPS }, fastStart: 'in-memory' });
  let failure: unknown = null;
  const encoder = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: (e) => (failure = e) });
  encoder.configure(cfg);
  const frames = Math.round(reel.duration * FPS);
  for (let i = 0; i < frames; i++) {
    if (signal?.aborted) { encoder.close(); throw new DOMException('Export cancelled', 'AbortError'); }
    if (failure) throw failure;
    reel.draw(ctx, i / FPS);
    const frame = new VideoFrame(canvas, { timestamp: Math.round((i * 1e6) / FPS), duration: Math.round(1e6 / FPS) });
    encoder.encode(frame, { keyFrame: i % (FPS * 2) === 0 });
    frame.close();
    while (encoder.encodeQueueSize > 8) await new Promise((r) => setTimeout(r, 2));
    if (i % 6 === 0) { onProgress(i / frames); await new Promise((r) => setTimeout(r, 0)); }
  }
  await encoder.flush();
  encoder.close();
  if (failure) throw failure;
  muxer.finalize();
  onProgress(1);
  return { blob: new Blob([muxer.target.buffer], { type: 'video/mp4' }), ext: 'mp4' };
}

async function recordRealtime(reel: Reel, canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D, onProgress: (p: number) => void, signal?: AbortSignal): Promise<Exported> {
  const types = ['video/mp4;codecs=avc1.42E01E', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'];
  const mime = types.find((t) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t));
  if (!mime) throw new Error('This browser cannot record video. Try Chrome, Edge or Safari.');
  reel.draw(ctx, 0);
  const stream = canvas.captureStream(FPS);
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 10_000_000 });
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const done = new Promise<void>((r) => (rec.onstop = () => r()));
  rec.start(250);
  const start = performance.now();
  await new Promise<void>((resolve, reject) => {
    const tick = () => {
      if (signal?.aborted) { rec.stop(); reject(new DOMException('Export cancelled', 'AbortError')); return; }
      const t = (performance.now() - start) / 1000;
      reel.draw(ctx, Math.min(t, reel.duration));
      onProgress(Math.min(1, t / reel.duration));
      if (t >= reel.duration + 0.2) resolve(); else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  rec.stop();
  await done;
  const ext = mime.startsWith('video/mp4') ? 'mp4' : 'webm';
  return { blob: new Blob(chunks, { type: mime.split(';')[0] }), ext };
}
