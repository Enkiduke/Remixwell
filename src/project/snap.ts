import type { LyricLine } from '../types';
import type { PlacedClip } from './types';

/** How close, in screen pixels, a dragged time has to come to a target before it snaps. */
export const SNAP_PX = 8;

export interface Snapped {
  time: number;
  /** The target it snapped to, or null when it didn't snap. */
  target: number | null;
}

/** Snaps `time` to the nearest target within `threshold` seconds. */
export function snapTime(time: number, targets: Iterable<number>, threshold: number): Snapped {
  let best: number | null = null;
  let bestDistance = threshold;
  for (const target of targets) {
    const distance = Math.abs(target - time);
    if (distance <= bestDistance) { best = target; bestDistance = distance; }
  }
  return best === null ? { time, target: null } : { time: best, target: best };
}

export interface SnapSources {
  placed: PlacedClip[];
  lyrics?: LyricLine[];
  /** Playhead time, when it should be a target (not while dragging the playhead itself). */
  playhead?: number;
  /** End of the song on the timeline. */
  songEnd?: number;
  /** Only cuts at or before this time: later ones move with a trim on the magnetic track. */
  cutsUpTo?: number;
}

/** Everything a drag can snap to: the playhead, cuts / clip edges, lyric line starts and the song's end. */
export function snapTargets({ placed, lyrics, playhead, songEnd, cutsUpTo = Infinity }: SnapSources): number[] {
  const targets: number[] = [0];
  for (const p of placed) {
    if (p.start <= cutsUpTo) targets.push(p.start);
    if (p.end <= cutsUpTo) targets.push(p.end);
  }
  for (const line of lyrics ?? []) targets.push(line.startTime);
  if (playhead !== undefined) targets.push(playhead);
  if (songEnd !== undefined) targets.push(songEnd);
  return targets;
}
