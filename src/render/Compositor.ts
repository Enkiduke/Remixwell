import { EMPTY_AUDIO_FEATURE, sampleSmoothedAudioFeatures } from '../audio/SceneAudioAnalysis';
import { LyricsRenderer } from '../lyrics/LyricsRenderer';
import { layersAt, placeClips } from '../project/timeline';
import type { MediaAsset, PlacedClip, Project } from '../project/types';
import type { AudioFeatureSet, LyricsData, LyricStyle } from '../types';
import { desktop, mediaUrl } from '../platform/desktop';
import { ClipDecoder } from './ClipDecoder';
import { GpuPipeline, type ClipRender } from './gpu/GpuPipeline';

export interface FrameExtras {
  features?: AudioFeatureSet;
  lyrics?: LyricsData | null;
  lyricStyle?: LyricStyle | null;
}

const FROZEN_EPSILON = 1 / 60;
const DRIFT_TOLERANCE = 0.2;

function once(target: EventTarget, event: string, timeoutMs: number): Promise<void> {
  return new Promise((resolve) => {
    const done = () => { clearTimeout(timer); target.removeEventListener(event, done); resolve(); };
    const timer = setTimeout(done, timeoutMs);
    target.addEventListener(event, done);
  });
}

function hashSeed(text: string) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/**
 * Turns a project + time into pixels. Owns one GPU pipeline, one <video> element per video clip (so a transition
 * between two clips of the same file still has two independent playheads), the decoded images, and the lyric layer.
 */
export class Compositor {
  readonly pipeline: GpuPipeline;
  private project: Project | null = null;
  private placed: PlacedClip[] = [];
  private images = new Map<string, HTMLImageElement>();
  private videos = new Map<string, HTMLVideoElement>();
  private lyrics: LyricsRenderer;
  private lyricCanvas = document.createElement('canvas');
  /** Called when a video finishes seeking or an image finishes loading, so a paused preview can redraw. */
  onMediaReady?: () => void;
  /**
   * Export only: decode video clips in order with WebCodecs instead of seeking <video> elements (see ClipDecoder).
   * A clip whose file that path can't handle (null in `decoders`) still uses seeking.
   */
  sequentialDecode = false;
  private decoders = new Map<string, Promise<ClipDecoder | null>>();
  private decoded = new Map<string, VideoFrame>();
  private textureKeys = new Map<string, object>();
  private decodedLogged = new Set<string>();

  constructor(canvas: HTMLCanvasElement) {
    const pipeline = GpuPipeline.create(canvas);
    if (!pipeline) throw new Error('WebGL2 is not available on this device.');
    this.pipeline = pipeline;
    this.lyrics = new LyricsRenderer(this.lyricCanvas);
  }

  resize(width: number, height: number) {
    this.pipeline.resize(width, height);
    if (this.lyrics.width !== this.pipeline.width || this.lyrics.height !== this.pipeline.height) {
      this.lyrics.resize(this.pipeline.width, this.pipeline.height);
    }
  }

  setProject(project: Project) {
    if (project === this.project) return;
    this.project = project;
    this.placed = placeClips(project.clips);
    // Drop players for clips that no longer exist.
    const ids = new Set(project.clips.map((clip) => clip.id));
    for (const [id, video] of this.videos) {
      if (!ids.has(id)) { video.pause(); video.removeAttribute('src'); video.load(); this.videos.delete(id); }
    }
  }

  private asset(id: string): MediaAsset | undefined {
    return this.project?.assets.find((asset) => asset.id === id);
  }

  private image(asset: MediaAsset): HTMLImageElement | null {
    let img = this.images.get(asset.id);
    if (!img) {
      img = new Image();
      img.crossOrigin = 'anonymous';
      img.decoding = 'async';
      img.onload = () => this.onMediaReady?.();
      img.src = asset.url;
      this.images.set(asset.id, img);
    }
    return img.complete && img.naturalWidth > 0 ? img : null;
  }

  private video(clipId: string, asset: MediaAsset): HTMLVideoElement {
    let video = this.videos.get(clipId);
    if (!video || video.dataset.asset !== asset.id) {
      video?.pause();
      video = document.createElement('video');
      video.crossOrigin = 'anonymous';
      video.muted = true;
      video.playsInline = true;
      video.preload = 'auto';
      video.dataset.asset = asset.id;
      video.addEventListener('seeked', () => this.onMediaReady?.());
      video.addEventListener('loadeddata', () => this.onMediaReady?.());
      video.src = asset.url;
      this.videos.set(clipId, video);
    }
    return video;
  }

  /** Keeps a clip's <video> at the right source time: playing in step while the transport plays, seeked while paused. */
  private syncVideo(video: HTMLVideoElement, target: number, frozen: boolean, playing: boolean) {
    if (video.readyState < 1) return;
    if (playing && !frozen) {
      if (Math.abs(video.currentTime - target) > DRIFT_TOLERANCE) video.currentTime = target;
      if (video.paused) void video.play().catch(() => undefined);
    } else {
      if (!video.paused) video.pause();
      if (Math.abs(video.currentTime - target) > 1 / 240 && !video.seeking) video.currentTime = target;
    }
  }

  /** Source time for a video clip at `clipTime`; outside the clip (in a transition) it holds the edge frame. */
  private videoTarget(placed: PlacedClip, asset: MediaAsset, clipTime: number) {
    const { clip } = placed;
    const end = Math.min(asset.duration, clip.inPoint + clip.duration) - FROZEN_EPSILON;
    const raw = clip.inPoint + clipTime;
    const target = Math.max(clip.inPoint, Math.min(end, raw));
    return { target, frozen: raw !== target };
  }

  /**
   * For export: waits until every picture the frame at `time` needs is decoded and every video sits on the exact
   * frame, so a following `render(time, false)` is frame-accurate.
   */
  async prepare(time: number): Promise<void> {
    const layers = layersAt(this.placed, time);
    const parts: Array<[PlacedClip, number]> = layers.kind === 'single' ? [[layers.clip, layers.clipTime]]
      : layers.kind === 'transition' ? [[layers.from, layers.fromTime], [layers.to, layers.toTime]] : [];
    await Promise.all(parts.map(async ([placed, clipTime]) => {
      const asset = this.asset(placed.clip.assetId);
      if (asset?.kind === 'image') {
        this.image(asset);
        const img = this.images.get(asset.id)!;
        if (!img.complete || img.naturalWidth === 0) await img.decode().catch(() => undefined);
      } else if (asset?.kind === 'video') {
        if (this.sequentialDecode && await this.prepareDecoded(placed, asset, clipTime)) return;
        const video = this.video(placed.clip.id, asset);
        if (!video.paused) video.pause();
        if (video.readyState < 1) await once(video, 'loadedmetadata', 10000);
        // A hair past the frame's start so float rounding never lands on the previous frame.
        const { target } = this.videoTarget(placed, asset, clipTime);
        const want = Math.min(target + 1e-3, Math.max(0, video.duration - 1e-3));
        if (Math.abs(video.currentTime - want) > 1e-4 || video.readyState < 2) {
          const seeked = once(video, 'seeked', 10000);
          video.currentTime = want;
          await seeked;
        }
        if (video.readyState < 2) await once(video, 'canplay', 10000);
      }
    }));
    if (this.sequentialDecode) {
      // Clips the export has moved past free their decoder (and its hardware surfaces) right away.
      for (const [id, pending] of this.decoders) {
        const placed = this.placed.find((p) => p.clip.id === id);
        if (placed && placed.end + 2 < time) {
          this.decoders.delete(id);
          this.decoded.delete(id);
          void pending.then((decoder) => decoder?.close());
        }
      }
    }
  }

  /** MP4 / MOV are demuxed directly; other containers on disk are first copied into an MP4 by ffmpeg. */
  private async openDecoder(asset: MediaAsset, start: number, end: number): Promise<ClipDecoder | null> {
    let reason = 'not an MP4/MOV file';
    if (/\.(mp4|m4v|mov)$/i.test(asset.name)) {
      const opened = await ClipDecoder.open(asset.url, start, end);
      if (typeof opened !== 'string') return opened;
      reason = opened;
    }
    // Other containers (or an MP4 mp4box couldn't use as is) get one try as a stream-copied MP4.
    if (reason === 'not an MP4/MOV file' || reason === 'the MP4/MOV could not be parsed') {
      const copy = asset.path && desktop ? await desktop.export.remux(asset.path) : null;
      if (copy) {
        const opened = await ClipDecoder.open(mediaUrl(copy), start, end);
        if (typeof opened !== 'string') return opened;
        reason = opened;
      } else if (reason === 'not an MP4/MOV file') {
        reason = 'not an MP4/MOV file and it could not be remuxed';
      }
    }
    console.log(`[export] ${asset.name}: seeking instead of decoding in order (${reason})`);
    return null;
  }

  /** Decodes the clip's frame for `clipTime` with its ClipDecoder. False when this clip has to use seeking. */
  private async prepareDecoded(placed: PlacedClip, asset: MediaAsset, clipTime: number): Promise<boolean> {
    const { clip } = placed;
    let pending = this.decoders.get(clip.id);
    if (!pending) {
      const end = Math.min(asset.duration, clip.inPoint + clip.duration);
      pending = this.openDecoder(asset, clip.inPoint, end).catch((error) => {
        console.warn('[export] sequential decode unavailable, seeking instead', error);
        return null;
      });
      this.decoders.set(clip.id, pending);
    }
    const decoder = await pending;
    if (!decoder) return false;
    if (!this.decodedLogged.has(clip.id)) { this.decodedLogged.add(clip.id); console.log(`[export] ${asset.name}: decoding in order (WebCodecs)`); }
    let frame: VideoFrame | null = null;
    try {
      frame = await decoder.frameAt(this.videoTarget(placed, asset, clipTime).target);
    } catch (error) {
      // A decode error part-way through: finish this clip by seeking instead of failing the export.
      console.warn(`[export] ${asset.name}: decoding failed, seeking instead`, error);
      decoder.close();
      this.decoders.set(clip.id, Promise.resolve(null));
    }
    if (!frame) { this.decoded.delete(clip.id); return false; }
    this.decoded.set(clip.id, frame);
    return true;
  }

  private clipInput(placed: PlacedClip, clipTime: number, playing: boolean, extras: FrameExtras, time: number): ClipRender {
    const { clip } = placed;
    const asset = this.asset(clip.assetId);
    let media: ClipRender['media'] = null;
    let stamp = 0;
    let mediaKey: object | undefined;
    const decoded = this.sequentialDecode ? this.decoded.get(clip.id) : undefined;
    if (asset?.kind === 'image') media = this.image(asset);
    else if (decoded) {
      media = decoded;
      stamp = decoded.timestamp;
      mediaKey = this.textureKeys.get(clip.id) ?? this.textureKeys.set(clip.id, {}).get(clip.id);
    } else if (asset?.kind === 'video') {
      const video = this.video(clip.id, asset);
      const { target, frozen } = this.videoTarget(placed, asset, clipTime);
      this.syncVideo(video, target, frozen, playing);
      if (video.readyState >= 2) { media = video; stamp = video.currentTime; }
    }
    return {
      media,
      mediaStamp: stamp,
      mediaKey,
      transform: clip.transform,
      effects: clip.effects,
      clipTime,
      clipDuration: clip.duration,
      audio: extras.features ? sampleSmoothedAudioFeatures(extras.features, time, 0.08) : EMPTY_AUDIO_FEATURE,
      seed: hashSeed(clip.id),
    };
  }

  /**
   * Draws the frame at `time`. `playing` lets video elements free-run instead of seeking every frame. With
   * `encodeBits` the frame is packed for the encoder (see GpuPipeline.encode) instead of drawn to the canvas.
   */
  render(time: number, playing: boolean, extras: FrameExtras = {}, encodeBits?: 8 | 10) {
    if (!this.project || this.pipeline.lost) return;
    const layers = layersAt(this.placed, time);
    const active = new Set<string>();
    let source: 'slot0' | 'transition' | 'black' = 'black';
    if (layers.kind === 'single') {
      active.add(layers.clip.clip.id);
      this.pipeline.renderClip(0, this.clipInput(layers.clip, layers.clipTime, playing, extras, time));
      source = 'slot0';
    } else if (layers.kind === 'transition') {
      active.add(layers.from.clip.id).add(layers.to.clip.id);
      this.pipeline.renderClip(0, this.clipInput(layers.from, layers.fromTime, playing, extras, time));
      this.pipeline.renderClip(1, this.clipInput(layers.to, layers.toTime, playing, extras, time));
      this.pipeline.transition(layers.transition.type, layers.progress, hashSeed(layers.to.clip.id));
      source = 'transition';
    }
    for (const [id, video] of this.videos) if (!active.has(id) && !video.paused) video.pause();

    let overlay: HTMLCanvasElement | null = null;
    if (extras.lyrics && extras.lyrics.lines.length > 0 && extras.lyricStyle) {
      this.lyrics.render(time, extras.lyrics, extras.lyricStyle);
      overlay = this.lyricCanvas;
    }
    if (encodeBits) this.pipeline.encode(source, overlay, encodeBits);
    else this.pipeline.output(source, overlay);
  }

  pauseAll() {
    for (const video of this.videos.values()) video.pause();
  }

  dispose() {
    for (const pending of this.decoders.values()) void pending.then((decoder) => decoder?.close());
    this.decoders.clear();
    this.decoded.clear();
    this.pauseAll();
    this.videos.clear();
    this.pipeline.dispose();
  }
}
