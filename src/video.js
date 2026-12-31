// Records a video that repeats without a jump. The scene itself repeats every
// `loop` seconds; a shorter video fades its last moments into those from just
// before its start.
import { mp4 } from './mp4.js';

const FPS = 30, FADE = 0.8;   // frames and seconds
const bitrate = (width, height) => Math.min(24e6, Math.max(6e6, width * height * FPS * 0.45));
// Small pictures are enlarged by a whole number, so strokes stay sharp once the
// video is squeezed. The encoder needs even sizes.
function frameSize({ width, height }) {
  const by = Math.max(1, Math.floor(1920 / Math.max(width, height)));
  return { by, width: (width * by) & ~1, height: (height * by) & ~1 };
}
// About how large a video will be, in megabytes.
export function videoSize(canvas, seconds) {
  const { width, height } = frameSize(canvas);
  return (bitrate(width, height) * seconds) / 8e6;
}
// H.264 from the best kind every current device plays, down to the plainest
const KINDS = ['avc1.640028', 'avc1.640033', 'avc1.4d0028', 'avc1.42e028', 'avc1.42e033'];

// lets the page breathe, even in a background tab, where timers are held back
const breathe = () => new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); r(); }; c.port2.postMessage(0); });

async function encoderFor(width, height) {
  if (!('VideoEncoder' in window)) return null;
  const setup = { width, height, framerate: FPS, bitrate: bitrate(width, height), latencyMode: 'quality', avc: { format: 'avc' } };
  for (const codec of KINDS) {
    try { if ((await VideoEncoder.isConfigSupported({ codec, ...setup })).supported) return { codec, ...setup }; } catch { /* try the next */ }
  }
  return null;
}

// painter: draws on its canvas when draw(t) is called, t from 0 to 1. progress(share) is called as it
// goes, and signal stops it. Returns { blob, type }.
export async function recordVideo(painter, draw, seconds, loop, { progress, signal }) {
  const { canvas } = painter;
  const { by, width, height } = frameSize(canvas);
  const setup = await encoderFor(width, height);
  if (!setup) return recordLive(canvas, draw, seconds, loop, { progress, signal });

  // Reading the pixels straight from WebGL is much faster than going by way of
  // another canvas. They come upside down, so turn them over while enlarging.
  const cw = canvas.width, ch = canvas.height, seen = new Uint8Array(cw * ch * 4), from = new Uint32Array(seen.buffer), to = new Uint32Array(width * height);
  const turnOver = () => {
    for (let y = 0; y < height; y++) {
      const row = y * width, source = (ch - 1 - Math.floor(y / by)) * cw;
      if (y % by) to.copyWithin(row, row - width, row);
      else if (by === 1) to.set(from.subarray(source, source + width), row);
      else for (let x = 0; x < width; x++) to[row + x] = from[source + ((x / by) | 0)];
    }
  };
  const frames = [], total = Math.round(seconds * FPS), fade = Math.round(FADE * FPS), whole = seconds % loop === 0, before = whole ? null : new Uint8Array(seen.length);
  let about = null, failed = null;
  const encoder = new VideoEncoder({
    output(chunk, extra) {
      if (extra?.decoderConfig?.description) about = extra.decoderConfig;
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      frames.push({ data, key: chunk.type === 'key' });
    },
    error(e) { failed = e; },
  });
  try {
    encoder.configure(setup);
    for (let i = 0; i < total; i++) {
      signal.throwIfAborted();
      if (failed) throw failed;
      draw((i / FPS / loop) % 1);
      painter.read(seen);
      const share = whole ? 0 : (i - (total - fade)) / fade;
      if (share > 0) {
        draw((1 + (i - total) / FPS / loop) % 1);
        painter.read(before);
        const k = Math.round(share * 256);
        for (let p = 0; p < seen.length; p++) seen[p] += ((before[p] - seen[p]) * k) >> 8;
      }
      turnOver();
      const frame = new VideoFrame(to, { format: 'RGBX', codedWidth: width, codedHeight: height, timestamp: Math.round((i * 1e6) / FPS), duration: Math.round(1e6 / FPS) });
      encoder.encode(frame, { keyFrame: i % (FPS * 3) === 0 });
      frame.close();
      progress((i + 1) / total);
      do { await breathe(); } while (encoder.encodeQueueSize > 4 && !failed && !signal.aborted);
    }
    await encoder.flush();
    if (failed) throw failed;
  } finally { if (encoder.state !== 'closed') encoder.close(); }
  const d = about.description, setupBytes = ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength) : new Uint8Array(d);
  return { blob: mp4(frames, { width, height, fps: FPS, setup: setupBytes, colour: about.colorSpace || {} }), type: 'mp4' };
}

// For browsers without an encoder of their own to offer: film the canvas as it
// plays, which takes as long as the loop does.
async function recordLive(canvas, draw, seconds, loop, { progress, signal }) {
  const type = ['video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find((t) => window.MediaRecorder?.isTypeSupported(t));
  if (!type || !canvas.captureStream) throw new Error('This browser cannot save video. Try a recent Chrome, Edge or Safari.');
  const recorder = new MediaRecorder(canvas.captureStream(FPS), { mimeType: type, videoBitsPerSecond: 16e6 }), parts = [];
  recorder.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
  const stopped = new Promise((r) => { recorder.onstop = r; });
  recorder.start();
  const start = performance.now();
  for (let t = 0; t < 1 && !signal.aborted; t = (performance.now() - start) / 1000 / seconds) {
    draw((t * seconds) / loop);
    progress(t);
    await new Promise(requestAnimationFrame);
  }
  recorder.stop();
  await stopped;
  signal.throwIfAborted();
  return { blob: new Blob(parts, { type }), type: type.startsWith('video/mp4') ? 'mp4' : 'webm' };
}
