import { effectiveTransitionDuration, placeClips } from '../project/timeline';
import type { Project } from '../project/types';

/**
 * Sound from video clips, shared by the live preview mix and the offline export mix so both play the same thing.
 *
 * A clip's audio is the source range its picture shows: [inPoint, inPoint + duration], heard over the clip's own span
 * on the timeline. Across a transition the two clips crossfade along the transition's progress (outgoing 1 → 0,
 * incoming 0 → 1); since each clip only has sound inside its own span, they meet at half level on the cut.
 */
export interface ClipAudioSegment {
  clipId: string;
  assetId: string;
  /** Timeline seconds. */
  start: number;
  end: number;
  /** Source seconds at `start`. */
  sourceStart: number;
  /** Gain envelope as [timeline seconds, gain] points, linear in between, covering [start, end]. */
  envelope: Array<[number, number]>;
}

export const DEFAULT_CLIP_VOLUME = 1;
export const MAX_CLIP_VOLUME = 2;

/**
 * Song vs clip audio. `balance` runs from -1 (song only) through 0 (both at full level) to 1 (clip audio only).
 */
export function mixGains(balance: number): { song: number; clips: number } {
  const b = Math.max(-1, Math.min(1, balance));
  return { song: b > 0 ? 1 - b : 1, clips: b < 0 ? 1 + b : 1 };
}

/** Every stretch of clip audio in the project (muted or silent clips, images and missing media are left out). */
export function clipAudioPlan(project: Project): ClipAudioSegment[] {
  const placed = placeClips(project.clips);
  const segments: ClipAudioSegment[] = [];
  placed.forEach((p, i) => {
    const { clip } = p;
    const asset = project.assets.find((a) => a.id === clip.assetId);
    const volume = clip.muted ? 0 : (clip.volume ?? DEFAULT_CLIP_VOLUME);
    if (!asset || asset.kind !== 'video' || asset.missing || volume <= 0) return;
    // Only as much as the source has (a clip held past the end of its file is silent there).
    const end = p.start + Math.max(0, Math.min(clip.duration, asset.duration - clip.inPoint));
    if (end <= p.start) return;
    const dIn = effectiveTransitionDuration(clip.transitionIn, placed[i - 1]?.clip, clip);
    const next = placed[i + 1];
    const dOut = next ? effectiveTransitionDuration(next.clip.transitionIn, clip, next.clip) : 0;
    const envelope: Array<[number, number]> = [];
    // Fade in: progress of the incoming transition, which is 0.5 at the cut.
    envelope.push([p.start, dIn > 0 ? 0.5 : 1]);
    if (dIn > 0) envelope.push([p.start + dIn / 2, 1]);
    // Fade out towards the next clip's transition, reaching 0.5 at the cut (if the source lasts that long).
    if (dOut > 0) {
      const from = p.end - dOut / 2;
      if (from < end) {
        envelope.push([Math.max(from, envelope[envelope.length - 1][0]), 1]);
        const atEnd = end >= p.end ? 0.5 : 1 - 0.5 * ((end - from) / (dOut / 2));
        envelope.push([end, atEnd]);
      }
    }
    if (envelope[envelope.length - 1][0] < end) envelope.push([end, 1]);
    segments.push({
      clipId: clip.id,
      assetId: asset.id,
      start: p.start,
      end,
      sourceStart: clip.inPoint,
      envelope: envelope.map(([t, g]) => [t, g * volume]),
    });
  });
  return segments;
}

/** The segment's gain at timeline `time` (0 outside it). */
export function segmentGainAt(segment: ClipAudioSegment, time: number): number {
  if (time < segment.start || time >= segment.end) return 0;
  const points = segment.envelope;
  for (let i = 1; i < points.length; i++) {
    const [t1, g1] = points[i];
    if (time <= t1) {
      const [t0, g0] = points[i - 1];
      return t1 > t0 ? g0 + ((g1 - g0) * (time - t0)) / (t1 - t0) : g1;
    }
  }
  return points[points.length - 1][1];
}
