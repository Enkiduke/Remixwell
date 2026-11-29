import { describe, expect, it } from 'vitest';
import { edgeDurations, layersAt, placeClips, sourceTimeAt } from './timeline';
import { DEFAULT_TRANSFORM, type VideoClip } from './types';

const clip = (inPoint: number, duration: number): VideoClip => ({ id: 'c', assetId: 'a', inPoint, duration, transform: DEFAULT_TRANSFORM, effects: [] });

describe('source time across transitions', () => {
  it('plays normally away from transitions', () => {
    expect(sourceTimeAt(clip(2, 5), 20, 1, { into: 1, out: 1 })).toEqual({ time: 3, rate: 1 });
  });

  it('uses footage before the in-point and after the out-point when the file has it', () => {
    const c = clip(2, 5); // source 2..7 of a 20 s file
    expect(sourceTimeAt(c, 20, -0.5, { into: 1, out: 1 }).time).toBeCloseTo(1.5);
    expect(sourceTimeAt(c, 20, -0.5, { into: 1, out: 1 }).rate).toBe(1);
    expect(sourceTimeAt(c, 20, 5.5, { into: 1, out: 1 }).time).toBeCloseTo(7.5);
  });

  it('slows an untrimmed incoming clip down instead of freezing, and joins normal playback at the end', () => {
    const c = clip(0, 10);
    const start = sourceTimeAt(c, 10, -0.5, { into: 1, out: 0 });
    const mid = sourceTimeAt(c, 10, 0, { into: 1, out: 0 });
    const end = sourceTimeAt(c, 10, 0.5, { into: 1, out: 0 });
    expect(start.time).toBe(0);
    expect(mid.time).toBeCloseTo(0.25);
    expect(mid.rate).toBe(0.5);
    expect(end.time).toBeCloseTo(0.5); // = normal playback at clipTime 0.5
  });

  it('slows an untrimmed outgoing clip down to its last frame', () => {
    const c = clip(0, 10);
    expect(sourceTimeAt(c, 10, 9.5, { into: 0, out: 1 }).time).toBeCloseTo(9.5);
    expect(sourceTimeAt(c, 10, 10, { into: 0, out: 1 }).time).toBeCloseTo(9.75);
    expect(sourceTimeAt(c, 10, 10.5, { into: 0, out: 1 }).time).toBeCloseTo(10 - 1 / 120);
  });

  it('never moves backwards through a transition', () => {
    for (const c of [clip(0, 10), clip(0.2, 9), clip(3, 4)]) {
      let prev = -Infinity;
      for (let t = -0.5; t <= c.duration + 0.5; t += 0.01) {
        const { time } = sourceTimeAt(c, 10, t, { into: 1, out: 1 });
        expect(time).toBeGreaterThanOrEqual(prev - 1e-9);
        prev = time;
      }
    }
  });
});

describe('start and end transitions', () => {
  const c = (id: string, duration: number, transitionIn?: VideoClip['transitionIn']): VideoClip => ({ id, assetId: 'a', inPoint: 0, duration, transform: DEFAULT_TRANSFORM, effects: [], transitionIn });
  const fade = { type: 'crossfade' as const, duration: 2 };

  it('fades the first clip in from black and the last out to black', () => {
    const placed = placeClips([c('a', 5), c('b', 5)]);
    const edges = { intro: fade, outro: { type: 'circle' as const, duration: 1 } };
    const start = layersAt(placed, 0.5, edges);
    expect(start.kind === 'single' && start.fade).toEqual({ edge: 'in', transition: fade, progress: 0.25 });
    expect(layersAt(placed, 2.5, edges)).not.toHaveProperty('fade');
    const end = layersAt(placed, 9.5, edges);
    expect(end.kind === 'single' && end.fade && [end.fade.edge, end.fade.progress]).toEqual(['out', 0.5]);
    expect(layersAt(placed, 10, edges).kind).toBe('empty');
  });

  it('never runs into the cut transition next to it', () => {
    const placed = placeClips([c('a', 3), c('b', 5, { type: 'crossfade', duration: 2 })]);
    expect(edgeDurations(placed, { intro: { type: 'crossfade', duration: 5 } }).intro).toBe(2); // 3 - 2/2
  });

  it('splits a single clip between both', () => {
    const placed = placeClips([c('a', 3)]);
    expect(edgeDurations(placed, { intro: fade, outro: fade })).toEqual({ intro: 1.5, outro: 1.5 });
    expect(edgeDurations(placed, { intro: fade })).toEqual({ intro: 2, outro: 0 });
  });
});
