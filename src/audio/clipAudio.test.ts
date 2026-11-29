import { describe, expect, it } from 'vitest';
import { emptyProject } from '../project/store';
import { DEFAULT_TRANSFORM, type MediaAsset, type Project, type VideoClip } from '../project/types';
import { clipAudioPlan, mixGains, segmentGainAt } from './clipAudio';

const video: MediaAsset = { id: 'v', name: 'v.mp4', kind: 'video', url: '', width: 1, height: 1, duration: 10 };
const image: MediaAsset = { id: 'i', name: 'i.jpg', kind: 'image', url: '', width: 1, height: 1, duration: 0 };
const clip = (id: string, patch: Partial<VideoClip> = {}): VideoClip => ({
  id, assetId: 'v', duration: 4, inPoint: 0, transform: DEFAULT_TRANSFORM, effects: [], ...patch,
});
const project = (clips: VideoClip[]): Project => ({ ...emptyProject(), assets: [video, image], clips });

describe('clip audio plan', () => {
  it('plays each clip\'s own source range over its span', () => {
    const plan = clipAudioPlan(project([clip('a', { inPoint: 2 }), clip('b', { inPoint: 5, duration: 3 })]));
    expect(plan.map((s) => [s.start, s.end, s.sourceStart])).toEqual([[0, 4, 2], [4, 7, 5]]);
    expect(segmentGainAt(plan[0], 1)).toBe(1);
    expect(segmentGainAt(plan[0], 4)).toBe(0);
  });

  it('leaves out images, muted and silent clips', () => {
    const plan = clipAudioPlan(project([clip('a', { assetId: 'i' }), clip('b', { muted: true }), clip('c', { volume: 0 }), clip('d', { volume: 1.5 })]));
    expect(plan.map((s) => s.clipId)).toEqual(['d']);
    expect(segmentGainAt(plan[0], 13)).toBeCloseTo(1.5);
  });

  it('crossfades along a transition, meeting at half level on the cut', () => {
    const plan = clipAudioPlan(project([clip('a'), clip('b', { transitionIn: { type: 'crossfade', duration: 2 } })]));
    const [a, b] = plan;
    expect(segmentGainAt(a, 2.9)).toBe(1);
    expect(segmentGainAt(a, 3.5)).toBeCloseTo(0.75);
    expect(segmentGainAt(a, 3.999)).toBeCloseTo(0.5, 2);
    expect(segmentGainAt(b, 4)).toBeCloseTo(0.5);
    expect(segmentGainAt(b, 4.5)).toBeCloseTo(0.75);
    expect(segmentGainAt(b, 5.1)).toBe(1);
    // Only one clip sounds at a time (each has sound inside its own span only).
    expect(segmentGainAt(b, 3.999)).toBe(0);
  });

  it('stops where the source runs out', () => {
    const plan = clipAudioPlan(project([clip('a', { inPoint: 8, duration: 4 })]));
    expect(plan[0].end).toBe(2);
  });

  it('balances song and clips', () => {
    expect(mixGains(0)).toEqual({ song: 1, clips: 1 });
    expect(mixGains(-1)).toEqual({ song: 1, clips: 0 });
    expect(mixGains(0.25)).toEqual({ song: 0.75, clips: 1 });
  });
});
