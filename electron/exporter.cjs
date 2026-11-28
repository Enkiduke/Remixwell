// Video export: frames rendered by the page arrive as raw RGBA and are piped into a native ffmpeg process, which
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
    const args = ['-hide_banner', '-y', '-loglevel', 'error',
      '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${width}x${height}`, '-framerate', String(fps), '-i', 'pipe:0'];
    if (options.audioWav) {
      this.audioPath = path.join(this.tempDir, 'audio.wav');
      fs.writeFileSync(this.audioPath, Buffer.from(options.audioWav));
      args.push('-i', this.audioPath);
    }
    // WebGL reads rows bottom-up; convert full-range sRGB to BT.709 video range and tag it so players agree.
    args.push('-vf', 'vflip,scale=out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+full_chroma_int',
      ...videoArgs(encoder, quality),
      '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-color_range', 'tv',
      '-r', String(fps));
    if (this.audioPath) args.push('-map', '0:v:0', '-map', '1:a:0', '-c:a', 'aac', '-b:a', '320k', '-ar', '48000');
    args.push('-t', duration.toFixed(3), '-movflags', '+faststart', outputPath);
    this.proc = spawn(ffmpeg, args, { stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true });
    this.proc.stderr.on('data', (chunk) => { this.stderr = (this.stderr + chunk.toString()).slice(-8000); });
    this.exited = new Promise((resolve) => this.proc.on('close', (code) => { this.done = true; resolve(code); }));
    this.proc.stdin.on('error', () => undefined);
  }

  /** Writes one frame; resolves once ffmpeg has room for more (backpressure keeps memory flat). */
  writeFrame(bytes) {
    if (this.done) return Promise.reject(new Error(this.failureMessage()));
    const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return new Promise((resolve, reject) => {
      const ok = this.proc.stdin.write(buffer, (error) => { if (error) reject(new Error(this.failureMessage())); });
      if (ok) resolve();
      else this.proc.stdin.once('drain', resolve);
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

  cancel() {
    try { this.proc.stdin.destroy(); this.proc.kill(); } catch { /* already gone */ }
    this.cleanup();
    try { fs.rmSync(this.options.outputPath, { force: true }); } catch { /* ignore */ }
  }

  cleanup() {
    try { fs.rmSync(this.tempDir, { recursive: true, force: true }); } catch { /* ignore */ }
  }

  failureMessage() {
    const lines = this.stderr.trim().split(/\r?\n/).filter(Boolean);
    return `ffmpeg failed: ${lines.slice(-3).join(' | ') || 'unknown error'}`;
  }
}

module.exports = { probe, ExportJob };
