import { useSyncExternalStore } from 'react';
import { AudioEngine } from '../audio/AudioEngine';
import { mixGains } from '../audio/clipAudio';
import { analyzeAudioBuffer } from '../audio/analysisClient';
import type { AudioFeatureSet } from '../types';
import { PlaybackClock } from '../audio/PlaybackClock';
import { projectDuration } from '../project/timeline';
import { useEditor } from '../project/store';
import type { Compositor, FrameExtras } from '../render/Compositor';

/**
 * The transport. The song (when there is one) is the master clock; without audio a wall clock stands in. The render
 * loop runs only while playing, or for a single frame when something changes while paused.
 */
class Player {
  readonly audio = new AudioEngine();
  readonly clock = new PlaybackClock();
  private compositor: Compositor | null = null;
  private extras: () => FrameExtras = () => ({});
  private playing = false;
  private listeners = new Set<() => void>();
  private raf = 0;
  private redrawQueued = false;
  private hasAudio = false;
  /** While true the song's clock drives time; otherwise a wall clock from wallStart/wallOffset does. */
  private audioDriven = false;
  private wallStart = 0;
  private wallOffset = 0;
  private pausedAt = 0;
  private analysis: AbortController | null = null;
  private featureCache = new WeakMap<AudioBuffer, AudioFeatureSet>();
  /** Per-frame audio features of the audible song, driving audio-reactive effects. */
  features: AudioFeatureSet | undefined;

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  get isPlaying() { return this.playing; }

  private emit() { for (const listener of this.listeners) listener(); }

  attach(compositor: Compositor | null, extras: () => FrameExtras) {
    this.compositor = compositor;
    this.extras = extras;
    if (compositor) compositor.onMediaReady = () => this.redraw();
    this.redraw();
  }

  /** Loads the song file (or clears it). */
  async setAudioFile(file: File | null) {
    this.pause();
    this.analysis?.abort();
    this.features = undefined;
    if (!file) { this.audio.stop(); this.hasAudio = false; this.redraw(); return; }
    const duration = await this.audio.loadFile(file);
    if (duration === null) return;
    this.hasAudio = true;
    this.audio.seek(this.pausedAt);
    this.redraw();
    const buffer = this.audio.originalAudioBuffer;
    if (buffer) void this.analyze(buffer);
  }

  /** Features for any buffer (e.g. the export mix), computed once and cached, without changing what is audible. */
  async featuresFor(buffer: AudioBuffer): Promise<AudioFeatureSet> {
    const cached = this.featureCache.get(buffer);
    if (cached) return cached;
    const features = await analyzeAudioBuffer(buffer, 60);
    this.featureCache.set(buffer, features);
    return features;
  }

  /** Recomputes the audio-reactive features for `buffer` (e.g. after mastering) off the main thread. */
  async analyze(buffer: AudioBuffer) {
    this.analysis?.abort();
    const cached = this.featureCache.get(buffer);
    if (cached) { this.features = cached; this.redraw(); return; }
    const controller = new AbortController();
    this.analysis = controller;
    try {
      const features = await analyzeAudioBuffer(buffer, 60, undefined, controller.signal);
      this.featureCache.set(buffer, features);
      if (!controller.signal.aborted) { this.features = features; this.redraw(); }
    } catch (error) {
      if (!controller.signal.aborted) console.warn('[player] audio analysis failed', error);
    }
  }

  duration() { return projectDuration(useEditor.getState().project); }

  time(): number {
    if (!this.playing) return this.pausedAt;
    if (this.audioDriven) {
      if (this.audio.isPlaying) return this.audio.getCurrentTime();
      // The song ended but the video runs longer: hand over to the wall clock from the song's end.
      this.startWallClock(this.audio.duration);
    }
    return this.wallOffset + (performance.now() - this.wallStart) / 1000;
  }

  private startWallClock(from: number) {
    this.audioDriven = false;
    this.wallOffset = from;
    this.wallStart = performance.now();
  }

  play() {
    if (this.playing) return;
    const duration = this.duration();
    if (duration <= 0) return;
    if (this.pausedAt >= duration - 0.01) this.pausedAt = 0;
    this.playing = true;
    this.audio.resume();
    if (this.hasAudio && this.pausedAt < this.audio.duration) {
      this.audio.seek(this.pausedAt);
      this.audioDriven = this.audio.play();
      if (!this.audioDriven) this.startWallClock(this.pausedAt);
    } else this.startWallClock(this.pausedAt);
    this.emit();
    this.loop();
  }

  pause() {
    if (!this.playing) return;
    this.pausedAt = this.time();
    this.playing = false;
    this.audio.pause();
    this.compositor?.pauseAll();
    cancelAnimationFrame(this.raf);
    this.clock.set(this.pausedAt);
    this.emit();
    this.redraw();
  }

  toggle() { if (this.playing) this.pause(); else this.play(); }

  seek(time: number) {
    const t = Math.max(0, Math.min(this.duration(), time));
    if (this.playing) {
      if (this.hasAudio && t < this.audio.duration) {
        this.audio.seek(t);
        this.audioDriven = this.audio.isPlaying || this.audio.play();
        if (!this.audioDriven) this.startWallClock(t);
      } else {
        this.audio.pause();
        this.startWallClock(t);
      }
    } else {
      this.pausedAt = t;
      this.audio.seek(t);
    }
    this.clock.set(t);
    this.redraw();
  }

  step(frames: number) {
    const fps = useEditor.getState().project.settings.fps;
    this.pause();
    this.seek(Math.round((this.pausedAt + frames / fps) * fps) / fps);
  }

  /** Renders one frame on the next animation frame (coalesced). */
  redraw() {
    if (this.playing || this.redrawQueued) return;
    this.redrawQueued = true;
    requestAnimationFrame(() => {
      this.redrawQueued = false;
      if (!this.playing) this.compositor?.render(this.pausedAt, false, this.extras());
    });
  }

  private loop = () => {
    if (!this.playing) return;
    let t = this.time();
    const duration = this.duration();
    if (t >= duration) {
      t = duration;
      this.pausedAt = duration;
      this.playing = false;
      this.audio.pause();
      this.compositor?.pauseAll();
      this.clock.set(t);
      this.emit();
      this.compositor?.render(Math.max(0, t - 1e-3), false, this.extras());
      return;
    }
    this.compositor?.render(t, true, this.extras());
    this.clock.tick(t, performance.now());
    this.raf = requestAnimationFrame(this.loop);
  };
}

export const player = new Player();

// Song vs clip audio balance (and the song's own level) follow the project.
const applyMix = (project: ReturnType<typeof useEditor.getState>['project']) => {
  const gains = mixGains(project.audioBalance);
  player.audio.setMix(gains.song * (project.audio?.volume ?? 1), gains.clips);
};
applyMix(useEditor.getState().project);
useEditor.subscribe((state, previous) => { if (state.project !== previous.project) applyMix(state.project); });

export function usePlaying() {
  return useSyncExternalStore(player.subscribe, () => player.isPlaying);
}

export function usePlayhead() {
  return useSyncExternalStore(player.clock.subscribe, player.clock.getSnapshot);
}
