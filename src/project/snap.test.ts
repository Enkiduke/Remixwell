import { describe, expect, it } from 'vitest';
import { snapTargets, snapTime } from './snap';
import { placeClips } from './timeline';
import { DEFAULT_TRANSFORM, type VideoClip } from './types';

const clip = (id: string, duration: number): VideoClip => ({ id, assetId: 'a', duration, inPoint: 0, transform: DEFAULT_TRANSFORM, effects: [] });

describe('snapping', () => {
  it('snaps to the nearest target within the threshold', () => {
    expect(snapTime(4.9, [0, 5, 10], 0.2)).toEqual({ time: 5, target: 5 });
    expect(snapTime(5.06, [5, 5.1], 0.2)).toEqual({ time: 5.1, target: 5.1 });
  });

  it('leaves the time alone outside the threshold', () => {
    expect(snapTime(4.5, [0, 5, 10], 0.2)).toEqual({ time: 4.5, target: null });
  });

  it('collects cuts, lyric starts, the playhead and the song end', () => {
    const placed = placeClips([clip('a', 2), clip('b', 3)]);
    const targets = snapTargets({ placed, lyrics: [{ id: 0, startTime: 7, endTime: 9, text: 'x' }], playhead: 1.5, songEnd: 30 });
    for (const t of [0, 2, 5, 7, 1.5, 30]) expect(targets).toContain(t);
  });

  it('skips cuts that move with a trim', () => {
    const placed = placeClips([clip('a', 2), clip('b', 3), clip('c', 4)]);
    const targets = snapTargets({ placed, cutsUpTo: 2 });
    expect(targets).toContain(2);
    expect(targets).not.toContain(5);
    expect(targets).not.toContain(9);
  });
});
