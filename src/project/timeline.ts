import type { PlacedClip, Project, Transition, VideoClip } from './types';

/** Start/end of every clip on the magnetic main track. */
export function placeClips(clips: VideoClip[]): PlacedClip[] {
  const placed: PlacedClip[] = [];
  let cursor = 0;
  clips.forEach((clip, index) => {
    placed.push({ clip, index, start: cursor, end: cursor + clip.duration });
    cursor += clip.duration;
  });
  return placed;
}

export function videoDuration(clips: VideoClip[]): number {
  return clips.reduce((sum, clip) => sum + clip.duration, 0);
}

/** The project's length: whichever is longer, the video track or the song. */
export function projectDuration(project: Project): number {
  const audio = project.audio ? project.assets.find((asset) => asset.id === project.audio!.assetId) : undefined;
  const audioEnd = audio ? project.audio!.offset + audio.duration : 0;
  const lyricsEnd = project.lyrics?.lines.reduce((max, line) => Math.max(max, line.endTime), 0) ?? 0;
  return Math.max(videoDuration(project.clips), audioEnd, lyricsEnd);
}

/** A transition can never be longer than either clip it joins can give up (half its length each side). */
export function effectiveTransitionDuration(transition: Transition | undefined, prev: VideoClip | undefined, next: VideoClip): number {
  if (!transition || !prev) return 0;
  return Math.max(0, Math.min(transition.duration, prev.duration, next.duration));
}

/** A start or end transition in progress: from black into the first clip (`in`) or from the last clip to black. */
export interface EdgeFade { edge: 'in' | 'out'; transition: Transition; progress: number }

export type FrameLayers =
  | { kind: 'empty' }
  | { kind: 'single'; clip: PlacedClip; clipTime: number; fade?: EdgeFade }
  | { kind: 'transition'; from: PlacedClip; to: PlacedClip; fromTime: number; toTime: number; transition: Transition; progress: number };

/**
 * What the compositor draws at `time`. A transition is centred on the cut: the outgoing clip runs on past its end
 * (holding its last frame if the source has nothing more) and the incoming clip starts early (holding its first frame).
 */
export function layersAt(placed: PlacedClip[], time: number, edges: { intro?: Transition; outro?: Transition } = {}): FrameLayers {
  const layers = clipLayersAt(placed, time);
  if (layers.kind !== 'single') return layers;
  const { intro, outro } = edgeDurations(placed, edges);
  const last = placed[placed.length - 1];
  if (intro > 0 && layers.clip.index === 0 && time < intro) {
    return { ...layers, fade: { edge: 'in', transition: edges.intro!, progress: time / intro } };
  }
  if (outro > 0 && layers.clip === last && time >= last.end - outro) {
    return { ...layers, fade: { edge: 'out', transition: edges.outro!, progress: (time - (last.end - outro)) / outro } };
  }
  return layers;
}

/**
 * Seconds the start and end transitions actually take: as set, but never into the first or last clip's own
 * transition to its neighbour, and at most half the clip when one clip has both.
 */
export function edgeDurations(placed: PlacedClip[], edges: { intro?: Transition; outro?: Transition }): { intro: number; outro: number } {
  if (!placed.length) return { intro: 0, outro: 0 };
  const first = placed[0];
  const last = placed[placed.length - 1];
  const room = (p: PlacedClip, own: number) => p.clip.duration - own / 2;
  const both = placed.length === 1 && !!edges.intro && !!edges.outro;
  const intro = edges.intro ? Math.max(0, Math.min(edges.intro.duration, room(first, transitionSpans(placed, 0).out), both ? first.clip.duration / 2 : Infinity)) : 0;
  const outro = edges.outro ? Math.max(0, Math.min(edges.outro.duration, room(last, transitionSpans(placed, last.index).into), both ? last.clip.duration / 2 : Infinity)) : 0;
  return { intro, outro };
}

function clipLayersAt(placed: PlacedClip[], time: number): FrameLayers {
  if (placed.length === 0) return { kind: 'empty' };
  const last = placed[placed.length - 1];
  if (time >= last.end) return { kind: 'empty' };
  for (let i = 0; i < placed.length; i++) {
    const current = placed[i];
    const next = placed[i + 1];
    if (next) {
      const d = effectiveTransitionDuration(next.clip.transitionIn, current.clip, next.clip);
      if (d > 0 && time >= next.start - d / 2 && time < next.start + d / 2) {
        return {
          kind: 'transition', from: current, to: next,
          fromTime: time - current.start, toTime: time - next.start,
          transition: next.clip.transitionIn!, progress: (time - (next.start - d / 2)) / d,
        };
      }
    }
    if (time >= current.start && time < current.end) return { kind: 'single', clip: current, clipTime: time - current.start };
  }
  return { kind: 'empty' };
}

/** Seconds of a clip's own transitions: `into` from the clip before it, `out` into the clip after it. */
export function transitionSpans(placed: PlacedClip[], index: number): { into: number; out: number } {
  const p = placed[index];
  const next = placed[index + 1];
  return {
    into: effectiveTransitionDuration(p.clip.transitionIn, placed[index - 1]?.clip, p.clip),
    out: next ? effectiveTransitionDuration(next.clip.transitionIn, p.clip, next.clip) : 0,
  };
}

/**
 * Source time (seconds into the file) a video clip shows at `clipTime`, and the playback rate there.
 *
 * A transition is centred on the cut, so a clip is on screen for half a transition before its start and after its
 * end. There it uses the file's footage beyond the trim points when the file has it (rate 1). Where it doesn't (an
 * untrimmed clip), that side plays in slow motion across the whole transition instead of freezing on one frame: the
 * incoming clip runs from its first frame to where normal playback picks up at the transition's end, and the
 * outgoing clip from where the transition starts to its last frame.
 */
export function sourceTimeAt(clip: VideoClip, sourceDuration: number, clipTime: number, spans: { into: number; out: number }) {
  const last = Math.max(0, sourceDuration - 1 / 120);
  const clamp = (t: number) => Math.max(0, Math.min(last, t));
  const halfIn = spans.into / 2;
  const halfOut = spans.out / 2;
  if (halfIn > 0 && clipTime < halfIn) {
    const pre = Math.min(clip.inPoint, halfIn);
    const rate = (halfIn + pre) / (2 * halfIn);
    const t = Math.max(-halfIn, clipTime);
    return { time: clamp(clip.inPoint - pre + (t + halfIn) * rate), rate };
  }
  const end = clip.inPoint + clip.duration;
  if (halfOut > 0 && clipTime > clip.duration - halfOut) {
    const post = Math.max(0, Math.min(sourceDuration - end, halfOut));
    const rate = (halfOut + post) / (2 * halfOut);
    const t = Math.min(clip.duration + halfOut, clipTime);
    return { time: clamp(end - halfOut + (t - (clip.duration - halfOut)) * rate), rate };
  }
  return { time: clamp(clip.inPoint + clipTime), rate: 1 };
}

/** Index of the clip whose span contains `time`, or -1. */
export function clipIndexAt(placed: PlacedClip[], time: number): number {
  return placed.findIndex((p) => time >= p.start && time < p.end);
}

/** Time positions of every cut, for snapping. */
export function cutTimes(placed: PlacedClip[]): number[] {
  return [0, ...placed.map((p) => p.end)];
}

/**
 * Where a paste lands on the magnetic track: at the cut under the playhead (within half a frame), otherwise right
 * after the clip the playhead is in, so nothing gets split. Past the last clip it appends.
 */
export function pasteIndex(clips: VideoClip[], time: number, fps: number): number {
  const tolerance = 0.5 / fps;
  let start = 0;
  for (let i = 0; i < clips.length; i++) {
    if (Math.abs(time - start) <= tolerance) return i;
    const end = start + clips[i].duration;
    if (time < end - tolerance) return i + 1;
    start = end;
  }
  return clips.length;
}

export function formatTime(seconds: number, withFraction = false): string {
  const safe = Math.max(0, seconds);
  const m = Math.floor(safe / 60);
  const s = Math.floor(safe % 60);
  const base = `${m}:${String(s).padStart(2, '0')}`;
  if (!withFraction) return base;
  return `${base}.${String(Math.floor((safe % 1) * 100)).padStart(2, '0')}`;
}
