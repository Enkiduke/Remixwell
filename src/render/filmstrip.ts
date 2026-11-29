/**
 * Filmstrip frames for video clips on the timeline: small frames on a fixed time grid per asset, grabbed in the
 * background with a hidden <video> (so rotation and every codec the preview plays are handled the same way).
 * Frames come in coarse-to-fine order, so a long clip shows something everywhere after a few seeks and then sharpens.
 */

/** Frame height in CSS pixels (the video track is 64 px with a 2 px border). */
export const STRIP_HEIGHT = 60;
/** At most this many frames per asset; the grid step grows for long files. */
const MAX_FRAMES = 300;
const MIN_STEP = 0.25;

/** Grid step (seconds) for a file of this length. */
export const filmstripStep = (duration: number) => Math.max(MIN_STEP, duration / MAX_FRAMES);

/** Grid indices 0..count-1 in coarse-to-fine order: ends first, then halves, quarters, … */
export function coarseToFine(count: number): number[] {
  if (count <= 0) return [];
  const order: number[] = [];
  const seen = new Uint8Array(count);
  const push = (i: number) => { if (i >= 0 && i < count && !seen[i]) { seen[i] = 1; order.push(i); } };
  push(0);
  push(count - 1);
  for (let span = count - 1; span >= 1; span = Math.floor(span / 2)) {
    for (let i = 0; i < count; i += span) push(i);
    if (span === 1) break;
  }
  for (let i = 0; i < count; i++) push(i);
  return order;
}

/** Index of the nearest ready frame to `index` (searching outward), or -1. */
export function nearestReady(ready: ArrayLike<unknown>, index: number): number {
  const n = ready.length;
  const i0 = Math.max(0, Math.min(n - 1, index));
  for (let d = 0; d < n; d++) {
    if (i0 - d >= 0 && ready[i0 - d]) return i0 - d;
    if (i0 + d < n && ready[i0 + d]) return i0 + d;
  }
  return -1;
}

export class Filmstrip {
  readonly step: number;
  readonly frames: (ImageBitmap | undefined)[];
  readonly frameWidth: number;
  private listeners = new Set<() => void>();
  private notifyQueued = false;

  readonly url: string;
  readonly duration: number;

  constructor(url: string, duration: number, aspect: number) {
    this.url = url;
    this.duration = duration;
    this.step = filmstripStep(duration);
    this.frames = new Array(Math.max(1, Math.floor(duration / this.step) + 1));
    this.frameWidth = Math.max(30, Math.round(STRIP_HEIGHT * aspect));
  }

  /** The ready frame nearest to source time `time`, if any. */
  frameAt(time: number): ImageBitmap | undefined {
    const i = nearestReady(this.frames, Math.round(time / this.step));
    return i < 0 ? undefined : this.frames[i];
  }

  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  /** Called as frames arrive; batched to one notification per animation frame. */
  set(index: number, bitmap: ImageBitmap) {
    this.frames[index] = bitmap;
    if (this.notifyQueued) return;
    this.notifyQueued = true;
    requestAnimationFrame(() => { this.notifyQueued = false; for (const l of this.listeners) l(); });
  }
}

const strips = new Map<string, Filmstrip>();
const queue: Filmstrip[] = [];
let running = false;
let paused = false;
let resume: (() => void) | null = null;

/** Holds extraction while an export runs, so it has the video decoder to itself. */
export function pauseFilmstrips(pause: boolean) {
  paused = pause;
  if (!pause) { resume?.(); resume = null; }
}

/** The filmstrip for a video file, started in the background on first use. */
export function filmstripFor(url: string, duration: number, width: number, height: number): Filmstrip {
  let strip = strips.get(url);
  if (!strip) {
    strip = new Filmstrip(url, duration, width / Math.max(1, height));
    strips.set(url, strip);
    queue.push(strip);
    void pump();
  }
  return strip;
}

/** Extracts one strip at a time, so a project full of clips doesn't start dozens of decoders at once. */
async function pump() {
  if (running) return;
  running = true;
  try {
    while (queue.length) await extract(queue.shift()!);
  } finally {
    running = false;
  }
}

async function extract(strip: Filmstrip) {
  const video = document.createElement('video');
  video.crossOrigin = 'anonymous';
  video.muted = true;
  video.preload = 'auto';
  video.src = strip.url;
  try {
    await new Promise<void>((resolve, reject) => {
      video.onloadeddata = () => resolve();
      video.onerror = () => reject(new Error('filmstrip: could not load video'));
    });
    const width = strip.frameWidth * 2; // 2x for high-DPI screens
    const height = STRIP_HEIGHT * 2;
    for (const index of coarseToFine(strip.frames.length)) {
      while (paused) await new Promise<void>((r) => { resume = r; });
      const time = Math.min(index * strip.step, Math.max(0, video.duration - 0.05));
      await new Promise<void>((resolve, reject) => {
        video.onseeked = () => resolve();
        video.onerror = () => reject(new Error('filmstrip: seek failed'));
        video.currentTime = time;
      });
      strip.set(index, await createImageBitmap(video, { resizeWidth: width, resizeHeight: height, resizeQuality: 'medium' }));
    }
  } catch (error) {
    console.warn(error);
  } finally {
    video.removeAttribute('src');
    video.load();
  }
}
