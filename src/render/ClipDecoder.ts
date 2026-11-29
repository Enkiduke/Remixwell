import { createFile, DataStream, Endianness, MP4BoxBuffer, type Sample, type Track } from 'mp4box';

/**
 * Frame-exact, sequential decoding of one clip range for export, using WebCodecs (hardware decode where the GPU
 * offers it). Seeking an HTMLVideoElement every frame re-decodes from the previous keyframe on the CPU; this decodes
 * each frame once, in order, and hands back VideoFrames the GPU uploads directly.
 *
 * MP4 / MOV only (demuxed with mp4box). `open` returns a reason for anything it can't handle exactly like the <video>
 * element would (other containers, unsupported codecs, mirrored tracks), and the caller falls back to seeking. Rotated
 * tracks (portrait phone clips) are decoded as stored; `rotation` says how to turn them upright.
 *
 * Only the file's index (moov) is read up front, with HTTP range requests; sample data is fetched in windows as the
 * decoder needs it, so file size doesn't matter. Files that can't be read that way (a server without ranges, or a
 * fragmented MP4) are read whole instead, up to 2 GB.
 */
const MAX_WHOLE_BYTES = 2 * 1024 ** 3;
/** Sample data fetched per range request while decoding. */
const WINDOW_BYTES = 8 * 1024 ** 2;

/** Byte ranges of a file at a URL (media:// serves ranges). Reads ahead in windows, as decoding goes forward. */
class RangeReader {
  private window: { start: number; bytes: Uint8Array } | null = null;
  private url: string;
  /** File size in bytes (from the first range response). */
  size = 0;
  constructor(url: string) { this.url = url; }

  async fetch(start: number, length: number): Promise<Uint8Array> {
    const response = await fetch(this.url, { headers: { Range: `bytes=${start}-${start + length - 1}` } });
    if (response.status !== 206) { void response.body?.cancel(); throw new Error(`range request answered ${response.status}`); }
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length !== length) throw new Error('short range read');
    return bytes;
  }

  async read(start: number, length: number): Promise<Uint8Array> {
    const w = this.window;
    if (!w || start < w.start || start + length > w.start + w.bytes.length) {
      this.window = { start, bytes: await this.fetch(start, Math.max(length, Math.min(WINDOW_BYTES, this.size - start))) };
    }
    const { start: at, bytes } = this.window!;
    return bytes.slice(start - at, start - at + length);
  }
}

type Parsed = { file: ReturnType<typeof createFile>; track: Track; samples: Sample[]; reader: RangeReader | null };

/**
 * Reads only the index: walks the top-level boxes with tiny range requests, then hands mp4box the ftyp and moov boxes
 * (moov placed right after ftyp, so it parses even when it sits after the media data, as phones and cameras write it;
 * sample offsets are absolute, so that's harmless). Null when this file has to be read whole instead.
 */
async function parseByRanges(url: string): Promise<Parsed | string | null> {
  const reader = new RangeReader(url);
  let head: Response;
  try { head = await fetch(url, { headers: { Range: 'bytes=0-15' } }); } catch { return 'the file could not be read'; }
  if (head.status !== 206) { void head.body?.cancel(); return null; }
  reader.size = Number(/\/(\d+)$/.exec(head.headers.get('content-range') ?? '')?.[1] ?? 0);
  void head.body?.cancel();
  if (!reader.size) return null;
  const boxes: Array<{ type: string; start: number; size: number }> = [];
  for (let at = 0; at + 8 <= reader.size && boxes.length < 64;) {
    const h = new DataView((await reader.fetch(at, Math.min(16, reader.size - at))).buffer);
    let size = h.getUint32(0);
    const type = String.fromCharCode(h.getUint8(4), h.getUint8(5), h.getUint8(6), h.getUint8(7));
    if (size === 1) size = Number(h.getBigUint64(8));
    else if (size === 0) size = reader.size - at;
    if (size < 8) return null;
    boxes.push({ type, start: at, size });
    if (type === 'moof') return null; // fragmented: samples live outside moov
    at += size;
  }
  const ftyp = boxes.find((b) => b.type === 'ftyp');
  const moov = boxes.find((b) => b.type === 'moov');
  if (!moov) return 'the MP4/MOV has no index (moov)';
  const file = createFile();
  let failed = false;
  let info: Parameters<NonNullable<typeof file.onReady>>[0] | null = null;
  file.onError = () => { failed = true; };
  file.onReady = (movie) => { info = movie; };
  let fileStart = 0;
  for (const box of ftyp ? [ftyp, moov] : [moov]) {
    const bytes = await reader.fetch(box.start, box.size);
    file.appendBuffer(MP4BoxBuffer.fromArrayBuffer(bytes.buffer as ArrayBuffer, fileStart));
    fileStart += box.size;
  }
  file.flush();
  const movie = info as Parameters<NonNullable<typeof file.onReady>>[0] | null;
  if (failed || !movie) return 'the MP4/MOV could not be parsed';
  const track = movie.tracks.find((t) => t.video);
  if (!track) return 'no video track';
  const samples = file.getTrackSamplesInfo(track.id);
  if (samples.length === 0) return null;
  return { file, track, samples, reader };
}

/** The old path: the whole file streamed through mp4box once, keeping every video sample's data. */
async function parseWhole(url: string): Promise<Parsed | string> {
  const response = await fetch(url).catch(() => null);
  if (!response?.ok || !response.body) return 'the file could not be read';
  if (Number(response.headers.get('content-length') ?? 0) > MAX_WHOLE_BYTES) { void response.body.cancel(); return 'file is over 2 GB and can\'t be read in parts'; }
  // Keep media data that arrives before the index (moov at the end, as ffmpeg and many cameras write it).
  const file = createFile(true);
  let failed = false;
  let track: Track | undefined;
  const samples: Sample[] = [];
  file.onError = () => { failed = true; };
  // Samples are handed over while data is appended, so extraction starts as soon as the moov box is parsed.
  file.onReady = (info) => {
    track = info.tracks.find((t) => t.video);
    if (!track) return;
    file.onSamples = (_id, _user, batch) => { samples.push(...batch); };
    file.setExtractionOptions(track.id, null, { nbSamples: 500 });
    file.start();
  };
  const reader = response.body.getReader();
  let offset = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done || failed) break;
    const chunk = MP4BoxBuffer.fromArrayBuffer(value.slice().buffer, offset);
    offset += value.byteLength;
    file.appendBuffer(chunk);
  }
  file.flush();
  if (failed) return 'the MP4/MOV could not be parsed';
  if (!track || samples.length === 0) return 'no video track';
  return { file, track, samples, reader: null };
}

/**
 * Clockwise quarter turns from an MP4 track matrix [a b u; c d v; x y w] (a..d in 16.16 fixed point), as players
 * apply it: 0 for none, null for anything that isn't a plain rotation (mirroring, skew, scaling).
 */
export function matrixRotation(m: ArrayLike<number> | undefined): 0 | 1 | 2 | 3 | null {
  if (!m) return 0;
  const [a, b, c, d] = [m[0], m[1], m[3], m[4]].map((v) => Math.round(v / 65536));
  if (a === 1 && b === 0 && c === 0 && d === 1) return 0;
  if (a === 0 && b === 1 && c === -1 && d === 0) return 1;
  if (a === -1 && b === 0 && c === 0 && d === -1) return 2;
  if (a === 0 && b === -1 && c === 1 && d === 0) return 3;
  return null;
}

export class ClipDecoder {
  private decoder: VideoDecoder;
  private samples: Sample[];
  private next = 0;
  private frames: VideoFrame[] = [];
  private flushed = false;
  private drained = false;
  private error: Error | null = null;
  private wake: (() => void) | null = null;
  /** Presentation time of the track's first frame, in track units; the <video> element starts its clock there. */
  private origin: number;
  /** Clockwise quarter turns that show the frames upright (from the track matrix, as phones record portrait). */
  readonly rotation: 0 | 1 | 2 | 3;

  /** Fetches sample data on demand (null when every sample's data was read up front). */
  private reader: RangeReader | null;
  private feeding: Promise<void> | null = null;

  private constructor(config: VideoDecoderConfig, samples: Sample[], origin: number, rotation: 0 | 1 | 2 | 3, reader: RangeReader | null) {
    this.samples = samples;
    this.reader = reader;
    this.origin = origin;
    this.rotation = rotation;
    this.decoder = new VideoDecoder({
      output: (frame) => { this.frames.push(frame); this.frames.sort((a, b) => a.timestamp - b.timestamp); this.poke(); },
      error: (error) => { this.error = error; this.poke(); },
    });
    this.decoder.configure(config);
  }

  private poke() {
    const wake = this.wake;
    this.wake = null;
    wake?.();
  }

  /**
   * Opens `url` for decoding the source range [start, end] seconds. When this path can't be used, returns the reason
   * (a short phrase for the export log) and the caller seeks instead.
   */
  static async open(url: string, start: number, end: number): Promise<ClipDecoder | string> {
    if (typeof VideoDecoder === 'undefined') return 'WebCodecs is not available';
    const parsed = (await parseByRanges(url)) ?? (await parseWhole(url));
    if (typeof parsed === 'string') return parsed;
    const { file, track, samples, reader } = parsed;
    const rotation = matrixRotation(track.matrix as unknown as ArrayLike<number> | undefined);
    if (rotation === null) return 'mirrored or skewed track';

    const trak = file.getTrackById(track.id);
    let description: Uint8Array | undefined;
    for (const entry of trak.mdia.minf.stbl.stsd.entries as unknown as Array<Record<string, { write(s: DataStream): void } | undefined>>) {
      const box = entry.avcC ?? entry.hvcC ?? entry.vpcC ?? entry.av1C;
      if (box) {
        const stream = new DataStream(undefined, 0, Endianness.BIG_ENDIAN);
        box.write(stream);
        description = new Uint8Array(stream.buffer, 8); // skip the box header
        break;
      }
    }
    const config: VideoDecoderConfig = {
      codec: track.codec.startsWith('vp08') ? 'vp8' : track.codec,
      codedWidth: track.video!.width,
      codedHeight: track.video!.height,
      description,
      hardwareAcceleration: 'prefer-hardware',
    };
    const support = await VideoDecoder.isConfigSupported(config).catch(() => null);
    if (!support?.supported) return `codec ${config.codec} is not supported by WebCodecs here`;

    // Keep samples from the last keyframe at or before `start` up to the first keyframe past `end` (decode order).
    const scale = samples[0].timescale;
    const origin = samples.reduce((min, s) => Math.min(min, s.cts), Infinity);
    const at = (s: Sample) => (s.cts - origin) / scale;
    let first = 0;
    for (let i = 0; i < samples.length; i++) if (samples[i].is_sync && at(samples[i]) <= start + 1e-6) first = i;
    let last = samples.length;
    for (let i = first + 1; i < samples.length; i++) if (samples[i].is_sync && at(samples[i]) > end + 0.5) { last = i; break; }
    const range = samples.slice(first, last);
    samples.forEach((s, i) => { if (i < first || i >= last) s.data = undefined; }); // drop data we'll never decode
    return new ClipDecoder(config, range, origin, rotation, reader);
  }

  private async feed(count: number) {
    while (count-- > 0 && this.next < this.samples.length) {
      const s = this.samples[this.next++];
      const data = s.data ?? await this.reader!.read(s.offset, s.size);
      if (this.decoder.state === 'closed') return;
      this.decoder.decode(new EncodedVideoChunk({
        type: s.is_sync ? 'key' : 'delta',
        timestamp: Math.round(((s.cts - this.origin) / s.timescale) * 1e6),
        duration: Math.round((s.duration / s.timescale) * 1e6),
        data,
      }));
      s.data = undefined;
    }
    if (this.next >= this.samples.length && !this.flushed) {
      this.flushed = true;
      this.decoder.flush().then(() => { this.drained = true; this.poke(); }, (error) => { this.error = error as Error; this.poke(); });
    }
  }

  /**
   * The frame on screen at `time` seconds: the last one starting at or before it (like a seeked <video>). Times must
   * not go backwards. The frame stays owned by the decoder and is valid until the next call.
   */
  async frameAt(time: number): Promise<VideoFrame | null> {
    const target = Math.round((time + 1e-3) * 1e6);
    for (;;) {
      if (this.error) throw this.error;
      // Drop frames that a later frame (also at or before the target) replaces.
      while (this.frames.length >= 2 && this.frames[1].timestamp <= target) this.frames.shift()!.close();
      if (this.frames.length >= 2 || (this.drained && this.frames.length > 0)) return this.frames[0];
      if (this.drained) return null;
      // Need more output: keep a few chunks queued so a hardware decoder stays busy (B-frames need lookahead).
      // One feed at a time: it may wait for the next window of sample data. It doesn't wake this loop itself (that
      // would spin in microtasks and starve the decoder's output callbacks); new frames or the timeout do.
      if (this.decoder.decodeQueueSize < 4 && !this.feeding && !this.flushed) {
        this.feeding = this.feed(4 - this.decoder.decodeQueueSize)
          .catch((error) => { this.error = error as Error; this.poke(); })
          .finally(() => { this.feeding = null; });
      }
      await new Promise<void>((resolve) => { this.wake = resolve; setTimeout(resolve, 50); });
    }
  }

  close() {
    for (const frame of this.frames) frame.close();
    this.frames = [];
    if (this.decoder.state !== 'closed') this.decoder.close();
  }
}
