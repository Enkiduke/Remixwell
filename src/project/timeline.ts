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

export type FrameLayers =
  | { kind: 'empty' }
  | { kind: 'single'; clip: PlacedClip; clipTime: number }
  | { kind: 'transition'; from: PlacedClip; to: PlacedClip; fromTime: number; toTime: number; transition: Transition; progress: number };

/**
 * What the compositor draws at `time`. A transition is centred on the cut: the outgoing clip runs on past its end
 * (holding its last frame if the source has nothing more) and the incoming clip starts early (holding its first frame).
 */
export function layersAt(placed: PlacedClip[], time: number): FrameLayers {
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
