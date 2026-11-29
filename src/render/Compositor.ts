import { EMPTY_AUDIO_FEATURE, sampleSmoothedAudioFeatures } from '../audio/SceneAudioAnalysis';
import { LyricsRenderer } from '../lyrics/LyricsRenderer';
import { effectiveTransitionDuration, layersAt, placeClips, sourceTimeAt, transitionSpans } from '../project/timeline';
import type { MediaAsset, PlacedClip, Project } from '../project/types';
import type { AudioFeatureSet, LyricsData, LyricStyle } from '../types';
import { desktop, mediaUrl } from '../platform/desktop';
import { clipAudioPlan, segmentGainAt, type ClipAudioSegment } from '../audio/clipAudio';
import { ClipDecoder } from './ClipDecoder';
import { GpuPipeline, type ClipRender, type GlobalEffectsRender } from './gpu/GpuPipeline';

export interface FrameExtras {
  features?: AudioFeatureSet;
  lyrics?: LyricsData | null;
  lyricStyle?: LyricStyle | null;
}

const FROZEN_EPSILON = 1 / 60;
/** A playing preview video further than this from the clock is re-seeked; less is eased in with the playback rate. */
const DRIFT_TOLERANCE = 0.5;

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

const PROJECT_EFFECTS_SEED = hashSeed('remixwell:project-effects');

/**
 * Turns a project + time into pixels. Owns one GPU pipeline, one <video> element per video clip (so a transition
 * between two clips of the same file still has two independent playheads), the decoded images, and the lyric layer.
 */
/** How far ahead (seconds) the preview loads the next clips' videos. */
const PRELOAD_SECONDS = 3;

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
  private decoded = new Map<string, { frame: VideoFrame; rotation: 0 | 1 | 2 | 3 }>();
  private textureKeys = new Map<string, object>();
  private decodedLogged = new Set<string>();
  /**
   * Preview only: where video clips' own sound plays (Web Audio). Without it every <video> stays muted, as export
   * wants (export mixes clip audio offline instead; see export/exportAudio.ts).
   */
  audioOutput: (() => { context: AudioContext; bus: AudioNode }) | null = null;
  private clipGains = new Map<string, { gain: GainNode; source: MediaElementAudioSourceNode }>();
  private audioPlan: ClipAudioSegment[] = [];
  /** Timeline time and audio-clock time the clip gains were last scheduled from (null while paused). */
  private audioSchedule: { time: number; at: number; dirty: boolean } | null = null;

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
    this.audioPlan = clipAudioPlan(project);
    if (this.audioSchedule) this.audioSchedule.dirty = true;
    // Drop players for clips that no longer exist.
    const ids = new Set(project.clips.map((clip) => clip.id));
    for (const [id, video] of this.videos) {
      if (!ids.has(id)) { video.pause(); video.removeAttribute('src'); video.load(); this.videos.delete(id); this.dropClipAudio(id); }
    }
  }

  private asset(id: string): MediaAsset | undefined {
    return this.project?.assets.find((asset) => asset.id === id);
  }

  private image(asset: MediaAsset): HTMLImageElement | null {
    let img = this.images.get(asset.id);
    if (!img || img.dataset.url !== asset.url) {
      img = new Image();
      img.crossOrigin = 'anonymous';
      img.decoding = 'async';
      img.dataset.url = asset.url;
      img.onload = () => this.onMediaReady?.();
      img.src = asset.url;
      this.images.set(asset.id, img);
    }
    return img.complete && img.naturalWidth > 0 ? img : null;
  }

  private video(clipId: string, asset: MediaAsset): HTMLVideoElement {
    let video = this.videos.get(clipId);
    if (!video || video.dataset.asset !== asset.id || video.dataset.url !== asset.url) {
      video?.pause();
      this.dropClipAudio(clipId);
      video = document.createElement('video');
      video.crossOrigin = 'anonymous';
      video.muted = true;
      video.playsInline = true;
      video.preload = 'auto';
      video.dataset.asset = asset.id;
      video.dataset.url = asset.url;
      video.addEventListener('seeked', () => this.onMediaReady?.());
      video.addEventListener('loadeddata', () => this.onMediaReady?.());
      video.src = asset.url;
      this.videos.set(clipId, video);
      const output = this.audioOutput?.();
      if (output) {
        // The element's sound now goes only through this gain, which render() sets from the clip's audio envelope.
        const source = output.context.createMediaElementSource(video);
        const gain = output.context.createGain();
        gain.gain.value = 0;
        source.connect(gain).connect(output.bus);
        video.muted = false;
        this.clipGains.set(clipId, { gain, source });
        if (this.audioSchedule) this.audioSchedule.dirty = true;
      }
    }
    return video;
  }

  private dropClipAudio(clipId: string) {
    const nodes = this.clipGains.get(clipId);
    if (!nodes) return;
    nodes.source.disconnect();
    nodes.gain.disconnect();
    this.clipGains.delete(clipId);
  }

  /**
   * Preview: each clip's gain follows its envelope, scheduled on the audio clock (so fades are sample-accurate however
   * often frames are drawn), and is silent while paused. Rescheduled when playback starts or jumps, or the plan changes.
   */
  private updateClipAudio(time: number, playing: boolean) {
    const context = this.clipGains.values().next().value?.gain.context;
    if (!context) return;
    const now = context.currentTime;
    if (!playing) {
      if (!this.audioSchedule) return;
      this.audioSchedule = null;
      for (const { gain } of this.clipGains.values()) { gain.gain.cancelScheduledValues(now); gain.gain.setTargetAtTime(0, now, 0.005); }
      return;
    }
    const s = this.audioSchedule;
    if (s && !s.dirty && Math.abs(s.time + (now - s.at) - time) < 0.08) return;
    this.audioSchedule = { time, at: now, dirty: false };
    for (const [clipId, { gain }] of this.clipGains) {
      const segment = this.audioPlan.find((x) => x.clipId === clipId);
      const param = gain.gain;
      param.cancelScheduledValues(now);
      param.setValueAtTime(segment ? segmentGainAt(segment, time) : 0, now);
      if (!segment || time >= segment.end) continue;
      for (const [t, value] of segment.envelope) {
        if (t <= time) continue;
        // The clip's sound starts with a step at its first point; between points the gain ramps.
        if (t === segment.envelope[0][0]) param.setValueAtTime(value, now + (t - time));
        else param.linearRampToValueAtTime(value, now + (t - time));
      }
      param.setValueAtTime(0, now + (segment.end - time));
    }
  }

  /** Keeps a clip's <video> at the right source time: playing in step while the transport plays, seeked while paused. */
  private syncVideo(video: HTMLVideoElement, target: number, frozen: boolean, playing: boolean, speed = 1) {
    if (video.readyState < 1) return;
    if (playing && !frozen) {
      // Start in step; once running, jump only for real drift and otherwise pull it in by easing the playback rate
      // (start-up latency leaves a video a little behind, which would put its sound out of step with the song).
      const drift = video.currentTime - target;
      if (video.paused) {
        if (Math.abs(drift) > 0.02) video.currentTime = target;
        video.dataset.starting = '1';
        void video.play().then(() => { delete video.dataset.starting; }, () => { delete video.dataset.starting; });
      } else if (!video.dataset.starting) {
        // (Not while starting: until it really plays its clock stands still and would read as drift.)
        if (Math.abs(drift) > DRIFT_TOLERANCE) {
          video.currentTime = target;
          video.dataset.starting = '1';
          void once(video, 'seeked', 2000).then(() => { delete video.dataset.starting; });
        } else {
          const rate = speed * (Math.abs(drift) > 0.015 ? 1 - Math.max(-0.08, Math.min(0.08, drift)) : 1);
          if (Math.abs(video.playbackRate - rate) > 0.005) video.playbackRate = rate;
        }
      }
    } else {
      if (!video.paused) video.pause();
      if (video.playbackRate !== 1) video.playbackRate = 1;
      if (Math.abs(video.currentTime - target) > 1 / 240 && !video.seeking) video.currentTime = target;
    }
  }

  /**
   * Source time for a video clip at `clipTime`, and its playback rate there. In a transition it uses footage beyond
   * the trim, or slow motion where the file has none (see sourceTimeAt); `frozen` only at the very end of the file.
   */
  private videoTarget(placed: PlacedClip, asset: MediaAsset, clipTime: number) {
    const spans = transitionSpans(this.placed, placed.index);
    const { time, rate } = sourceTimeAt(placed.clip, asset.duration, clipTime, spans);
    return { target: time, rate, frozen: time >= asset.duration - FROZEN_EPSILON };
  }

  /**
   * For export: waits until every picture the frame at `time` needs is decoded and every video sits on the exact
   * frame, so a following `render(time, false)` is frame-accurate.
   */
  async prepare(time: number): Promise<void> {
    const layers = layersAt(this.placed, time, this.edges());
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
      // Including the footage either side that transitions may show (see sourceTimeAt).
      const spans = transitionSpans(this.placed, placed.index);
      pending = this.openDecoder(asset, Math.max(0, clip.inPoint - spans.into / 2), Math.min(asset.duration, end + spans.out / 2)).catch((error) => {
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
    this.decoded.set(clip.id, { frame, rotation: decoder.rotation });
    return true;
  }

  private clipInput(placed: PlacedClip, clipTime: number, playing: boolean, extras: FrameExtras, time: number): ClipRender {
    const { clip } = placed;
    const asset = this.asset(clip.assetId);
    let media: ClipRender['media'] = null;
    let stamp = 0;
    let mediaKey: object | undefined;
    let mediaRotation: ClipRender['mediaRotation'];
    const decoded = this.sequentialDecode ? this.decoded.get(clip.id) : undefined;
    if (asset?.kind === 'image') media = this.image(asset);
    else if (decoded) {
      media = decoded.frame;
      stamp = decoded.frame.timestamp;
      mediaRotation = decoded.rotation;
      mediaKey = this.textureKeys.get(clip.id) ?? this.textureKeys.set(clip.id, {}).get(clip.id);
    } else if (asset?.kind === 'video') {
      const video = this.video(clip.id, asset);
      const { target, frozen, rate } = this.videoTarget(placed, asset, clipTime);
      this.syncVideo(video, target, frozen, playing, rate);
      // Keyed by the element, so while it seeks or (re)starts the pipeline keeps showing its last frame.
      mediaKey = video;
      if (video.readyState >= 2 && !video.seeking) { media = video; stamp = video.currentTime; }
    }
    return {
      media,
      mediaStamp: stamp,
      mediaKey,
      mediaRotation,
      transform: clip.transform,
      effects: clip.effects,
      clipTime,
      clipDuration: clip.duration,
      audio: extras.features ? sampleSmoothedAudioFeatures(extras.features, time, 0.08) : EMPTY_AUDIO_FEATURE,
      seed: hashSeed(clip.id),
    };
  }

  private globalEffectsInput(time: number, extras: FrameExtras): GlobalEffectsRender {
    return {
      effects: this.project!.effects,
      time,
      audio: extras.features ? sampleSmoothedAudioFeatures(extras.features, time, 0.08) : EMPTY_AUDIO_FEATURE,
      seed: PROJECT_EFFECTS_SEED,
    };
  }

  /**
   * Draws the frame at `time`. `playing` lets video elements free-run instead of seeking every frame. With
   * `encodeBits` the frame is packed for the encoder (see GpuPipeline.encode) instead of drawn to the canvas.
   */
  render(time: number, playing: boolean, extras: FrameExtras = {}, encodeBits?: 8 | 10) {
    if (!this.project || this.pipeline.lost) return;
    const layers = layersAt(this.placed, time, this.edges());
    const active = new Set<string>();
    let source: 'slot0' | 'transition' | 'black' = 'black';
    const globalFx = this.globalEffectsInput(time, extras);
    if (layers.kind === 'single' && layers.fade) {
      // Start or end of the video: apply global effects to the clip before fading against black.
      active.add(layers.clip.clip.id);
      const into = layers.fade.edge === 'in';
      const clipSlot = into ? 1 : 0;
      this.pipeline.renderClip(clipSlot, this.clipInput(layers.clip, layers.clipTime, playing, extras, time));
      this.pipeline.applyEffects(clipSlot, globalFx);
      this.pipeline.renderBlack(into ? 0 : 1);
      this.pipeline.transition(layers.fade.transition.type, layers.fade.progress, hashSeed(layers.clip.clip.id + layers.fade.edge));
      source = 'transition';
    } else if (layers.kind === 'single') {
      active.add(layers.clip.clip.id);
      this.pipeline.renderClip(0, this.clipInput(layers.clip, layers.clipTime, playing, extras, time));
      this.pipeline.applyEffects(0, globalFx);
      source = 'slot0';
    } else if (layers.kind === 'transition') {
      active.add(layers.from.clip.id).add(layers.to.clip.id);
      this.pipeline.renderClip(0, this.clipInput(layers.from, layers.fromTime, playing, extras, time));
      this.pipeline.renderClip(1, this.clipInput(layers.to, layers.toTime, playing, extras, time));
      this.pipeline.transition(layers.transition.type, layers.progress, hashSeed(layers.to.clip.id));
      this.pipeline.applyEffects('transition', globalFx);
      source = 'transition';
    }
    if (!encodeBits) this.preloadUpcoming(time, active);
    for (const [id, video] of this.videos) if (!active.has(id) && !video.paused) video.pause();
    if (this.clipGains.size > 0) this.updateClipAudio(time, playing);

    let overlay: HTMLCanvasElement | null = null;
    if (extras.lyrics && extras.lyrics.lines.length > 0 && extras.lyricStyle) {
      this.lyrics.render(time, extras.lyrics, extras.lyricStyle);
      overlay = this.lyricCanvas;
    }
    if (encodeBits) this.pipeline.encode(source, overlay, encodeBits);
    else this.pipeline.output(source, overlay);
  }

  /**
   * Preview: loads the <video> of each clip that comes on screen within the next few seconds and parks it on its
   * first frame, so a transition or cut into it has a picture straight away instead of black while it loads.
   */
  private preloadUpcoming(time: number, active: Set<string>) {
    for (const placed of this.placed) {
      const lead = placed.start - effectiveTransitionDuration(placed.clip.transitionIn, this.placed[placed.index - 1]?.clip, placed.clip) / 2;
      if (lead <= time || lead - time > PRELOAD_SECONDS) continue;
      if (active.has(placed.clip.id)) continue;
      const asset = this.asset(placed.clip.assetId);
      if (asset?.kind === 'image') { this.image(asset); continue; }
      if (asset?.kind !== 'video' || asset.missing) continue;
      const video = this.video(placed.clip.id, asset);
      // Parked on the first frame the clip shows: half a transition before its start when it has one.
      const { target } = this.videoTarget(placed, asset, lead - placed.start);
      if (video.readyState >= 1 && !video.seeking && Math.abs(video.currentTime - target) > 1 / 240) video.currentTime = target;
      // Upload the parked frame once it's there, so the texture is ready before the clip is drawn.
      if (video.readyState >= 2 && !video.seeking) this.pipeline.warm(video, video.currentTime);
    }
  }

  private edges() {
    return { intro: this.project?.intro, outro: this.project?.outro };
  }

  pauseAll() {
    for (const video of this.videos.values()) video.pause();
    this.updateClipAudio(0, false);
  }

  dispose() {
    for (const pending of this.decoders.values()) void pending.then((decoder) => decoder?.close());
    this.decoders.clear();
    this.decoded.clear();
    this.pauseAll();
    for (const id of [...this.clipGains.keys()]) this.dropClipAudio(id);
    this.videos.clear();
    this.pipeline.dispose();
  }
}
