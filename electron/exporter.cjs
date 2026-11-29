// Video export: frames rendered by the page arrive as raw YUV 4:2:0 and are piped into a native ffmpeg process, which
// encodes them (x264/x265 for quality, NVENC/AMF/QSV for speed) and muxes the song in.
const { execFile, spawn } = require('node:child_process');
const { promisify } = require('node:util');

const run = promisify(execFile);
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

/** ffmpeg next to the app (bundled), then on PATH. */
async function findFfmpeg(resourcesPath) {
  const candidates = [
    resourcesPath && path.join(resourcesPath, 'ffmpeg', 'ffmpeg.exe'),
    path.join(__dirname, '..', 'vendor', 'ffmpeg', 'ffmpeg.exe'),
  ].filter(Boolean);
  for (const candidate of candidates) if (fs.existsSync(candidate)) return candidate;
  try {
    const { stdout } = await run(process.platform === 'win32' ? 'where' : 'which', ['ffmpeg']);
    return stdout.split(/\r?\n/).find(Boolean)?.trim() ?? null;
  } catch {
    return null;
  }
}

/** Encoders offered in the UI, best quality first. `test` encoders must succeed on a tiny clip to be offered. */
const ENCODERS = [
  { id: 'x264', codec: 'libx264', label: 'H.264 (x264) – best compatibility', kind: 'cpu' },
  { id: 'x265', codec: 'libx265', label: 'H.265 / HEVC (x265) – smaller files', kind: 'cpu' },
  { id: 'nvenc_h264', codec: 'h264_nvenc', label: 'H.264 NVIDIA GPU – fast', kind: 'gpu' },
  { id: 'nvenc_hevc', codec: 'hevc_nvenc', label: 'HEVC NVIDIA GPU – fast', kind: 'gpu' },
  { id: 'amf_h264', codec: 'h264_amf', label: 'H.264 AMD GPU – fast', kind: 'gpu' },
  { id: 'qsv_h264', codec: 'h264_qsv', label: 'H.264 Intel GPU – fast', kind: 'gpu' },
];

let probed = null;

/** Finds ffmpeg and the encoders that actually work on this machine (cached; runs once, off the main thread's back). */
function probe(resourcesPath) {
  probed ??= (async () => {
    const ffmpeg = await findFfmpeg(resourcesPath);
    if (!ffmpeg) return { ffmpeg: null, version: null, encoders: [] };
    const version = (await run(ffmpeg, ['-hide_banner', '-version'])).stdout.split(/\r?\n/)[0];
    const list = (await run(ffmpeg, ['-hide_banner', '-encoders'], { maxBuffer: 4 << 20 })).stdout;
    const usable = await Promise.all(ENCODERS.map(async (encoder) => {
      if (!new RegExp(`\\s${encoder.codec}\\s`).test(list)) return null;
      if (encoder.kind === 'gpu') {
        // Listed is not the same as usable: the GPU and driver must accept a real encode.
        try {
          await run(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=black:s=256x256:d=0.2', ...videoArgs(encoder.id, 'best'), '-f', 'null', '-'], { timeout: 15000 });
        } catch { return null; }
      }
      return { id: encoder.id, label: encoder.label, kind: encoder.kind };
    }));
    return { ffmpeg, version, encoders: usable.filter(Boolean) };
  })();
  return probed;
}

/** Encoder arguments for a quality level 'best' | 'high' | 'small'. */
function videoArgs(encoderId, quality) {
  // Self-test only: lossless x264, so two exports can be compared frame by frame (framemd5) without the encoder's
  // rate control spreading a one-frame difference across a whole GOP.
  if (quality === 'lossless' && encoderId === 'x264') return ['-c:v', 'libx264', '-preset', 'ultrafast', '-qp', '0', '-pix_fmt', 'yuv420p'];
  const q = { best: 0, high: 1, small: 2 }[quality] ?? 0;
  switch (encoderId) {
    case 'x264': return ['-c:v', 'libx264', '-preset', ['slow', 'medium', 'medium'][q], '-crf', String([15, 18, 23][q]), '-tune', 'film', '-profile:v', 'high', '-pix_fmt', 'yuv420p'];
    case 'x265': return ['-c:v', 'libx265', '-preset', ['slow', 'medium', 'medium'][q], '-crf', String([17, 20, 25][q]), '-pix_fmt', 'yuv420p10le', '-tag:v', 'hvc1', '-x265-params', 'log-level=error'];
    case 'nvenc_h264': return ['-c:v', 'h264_nvenc', '-preset', 'p7', '-rc', 'vbr', '-cq', String([17, 20, 25][q]), '-b:v', '0', '-profile:v', 'high', '-pix_fmt', 'yuv420p'];
    case 'nvenc_hevc': return ['-c:v', 'hevc_nvenc', '-preset', 'p7', '-rc', 'vbr', '-cq', String([19, 22, 27][q]), '-b:v', '0', '-pix_fmt', 'p010le', '-tag:v', 'hvc1'];
    case 'amf_h264': return ['-c:v', 'h264_amf', '-quality', 'quality', '-rc', 'cqp', '-qp_i', String([16, 19, 24][q]), '-qp_p', String([18, 21, 26][q]), '-pix_fmt', 'yuv420p'];
    case 'qsv_h264': return ['-c:v', 'h264_qsv', '-global_quality', String([17, 20, 25][q]), '-pix_fmt', 'nv12'];
    default: throw new Error(`Unknown encoder ${encoderId}`);
  }
}

class ExportJob {
  constructor(ffmpeg, options) {
    this.options = options;
    this.stderr = '';
    this.done = false;
    this.tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remixwell-export-'));
    const { width, height, fps, outputPath, encoder, quality, duration } = options;
    const pixelFormat = options.pixelFormat === 'yuv420p10le' ? 'yuv420p10le' : 'yuv420p';
    // Frames arrive already converted on the GPU to BT.709 limited-range YUV 4:2:0, top row first.
    const args = ['-hide_banner', '-y', '-loglevel', 'error',
      '-f', 'rawvideo', '-pix_fmt', pixelFormat, '-s', `${width}x${height}`, '-framerate', String(fps),
      '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-i', 'pipe:0'];
    if (options.audioWav) {
      this.audioPath = path.join(this.tempDir, 'audio.wav');
      fs.writeFileSync(this.audioPath, Buffer.from(options.audioWav));
      args.push('-i', this.audioPath);
    }
    args.push(...videoArgs(encoder, quality),
      '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-color_range', 'tv',
      '-r', String(fps));
    if (this.audioPath) args.push('-map', '0:v:0', '-map', '1:a:0', '-c:a', 'aac', '-b:a', '320k', '-ar', '48000');
    args.push('-t', duration.toFixed(3), '-movflags', '+faststart', outputPath);
    this.proc = spawn(ffmpeg, args, { stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true });
    // At normal priority Windows runs the encoder well below its speed when launched from the app (measured: x264
    // 24-28 fps vs 39-40 fps above normal on the same frames). The encoder is the bottleneck, so let it have the CPU.
    try { os.setPriority(this.proc.pid, os.constants.priority.PRIORITY_ABOVE_NORMAL); } catch { /* not permitted */ }
    this.proc.stderr.on('data', (chunk) => { this.stderr = (this.stderr + chunk.toString()).slice(-8000); });
    this.exited = new Promise((resolve) => this.proc.on('close', (code) => { this.done = true; resolve(code); }));
    this.proc.stdin.on('error', () => undefined);
  }

  /**
   * Queues one frame; resolves when that frame has gone into the pipe. (Not on 'drain': that only fires once the
   * whole queue is empty, which would leave ffmpeg idle while the next frame is rendered.) The page bounds how many
   * frames are outstanding, which keeps memory flat.
   */
  writeFrame(bytes) {
    if (this.done) return Promise.reject(new Error(this.failureMessage()));
    const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return new Promise((resolve, reject) => {
      this.proc.stdin.write(buffer, (error) => (error ? reject(new Error(this.failureMessage())) : resolve()));
    });
  }

  async finish() {
    this.proc.stdin.end();
    const code = await this.exited;
    this.cleanup();
    if (code !== 0) throw new Error(this.failureMessage());
    const size = fs.statSync(this.options.outputPath).size;
    return { outputPath: this.options.outputPath, size };
  }

  /**
   * Stops ffmpeg and deletes the partial file. Waits for ffmpeg to exit first: on Windows the file can't be deleted
   * while the process still has it open (it was silently left behind), and a just-exited handle can linger briefly.
   */
  async cancel() {
    try { this.proc.stdin.destroy(); this.proc.kill(); } catch { /* already gone */ }
    await Promise.race([this.exited, new Promise((resolve) => setTimeout(resolve, 5000))]);
    this.cleanup();
    for (let attempt = 0; attempt < 20; attempt++) {
      try { fs.rmSync(this.options.outputPath, { force: true }); return; } catch { await new Promise((resolve) => setTimeout(resolve, 100)); }
    }
  }

  cleanup() {
    try { fs.rmSync(this.tempDir, { recursive: true, force: true }); } catch { /* ignore */ }
  }

  failureMessage() {
    const lines = this.stderr.trim().split(/\r?\n/).filter(Boolean);
    return `ffmpeg failed: ${lines.slice(-3).join(' | ') || 'unknown error'}`;
  }
}

/** Temporary MP4 copies of clips, by source path + modification time. Removed when the app quits. */
const remuxed = new Map();
let remuxDir = null;

/**
 * Copies a clip's video stream (no re-encode) into an MP4 so the page can demux it for WebCodecs decoding.
 * Used for WebM / MKV and other containers the page can't read itself. Resolves to the copy's path, or null.
 */
async function remuxForDecode(resourcesPath, inputPath) {
  const { ffmpeg } = await probe(resourcesPath);
  if (!ffmpeg) return null;
  let stat;
  try { stat = fs.statSync(inputPath); } catch { return null; }
  const key = `${inputPath}|${stat.mtimeMs}|${stat.size}`;
  if (!remuxed.has(key)) {
    remuxDir ??= fs.mkdtempSync(path.join(os.tmpdir(), 'remixwell-decode-'));
    const out = path.join(remuxDir, `${remuxed.size}.mp4`);
    remuxed.set(key, run(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-i', inputPath, '-map', '0:v:0', '-c', 'copy', '-an', '-f', 'mp4', out],
      { timeout: 120000, windowsHide: true }).then(() => out, () => null));
  }
  return remuxed.get(key);
}

/**
 * Decodes a clip's sound to a temporary 32-bit float WAV at `sampleRate` (stereo), for the export's offline mix.
 * ffmpeg handles every container and codec the clips may use (and AAC priming / edit lists) the way players do.
 * Resolves to the WAV's path, or null when the file has no audio.
 */
async function extractAudio(resourcesPath, inputPath, sampleRate) {
  const { ffmpeg } = await probe(resourcesPath);
  if (!ffmpeg) return null;
  let stat;
  try { stat = fs.statSync(inputPath); } catch { return null; }
  const key = `audio|${inputPath}|${stat.mtimeMs}|${stat.size}|${sampleRate}`;
  if (!remuxed.has(key)) {
    remuxDir ??= fs.mkdtempSync(path.join(os.tmpdir(), 'remixwell-decode-'));
    const out = path.join(remuxDir, `${remuxed.size}.wav`);
    remuxed.set(key, run(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-i', inputPath, '-map', '0:a:0', '-vn',
      '-ac', '2', '-ar', String(sampleRate), '-c:a', 'pcm_f32le', '-f', 'wav', out],
      { timeout: 300000, windowsHide: true }).then(() => out, () => null));
  }
  return remuxed.get(key);
}

function cleanupRemuxed() {
  if (remuxDir) try { fs.rmSync(remuxDir, { recursive: true, force: true }); } catch { /* ignore */ }
}

module.exports = { probe, ExportJob, remuxForDecode, extractAudio, cleanupRemuxed };
