import { describe, expect, it } from 'vitest';
import { coarseToFine, filmstripStep, nearestReady } from './filmstrip';

describe('filmstrip', () => {
  it('visits every frame once, coarse first', () => {
    for (const n of [1, 2, 3, 10, 41, 301]) {
      const order = coarseToFine(n);
      expect([...order].sort((a, b) => a - b)).toEqual(Array.from({ length: n }, (_, i) => i));
    }
    const order = coarseToFine(41);
    expect(order.slice(0, 3)).toEqual([0, 40, 20]);
    // After 9 frames the largest gap is a quarter-ish of the clip at most.
    const first = [...order.slice(0, 9)].sort((a, b) => a - b);
    expect(Math.max(...first.slice(1).map((v, i) => v - first[i]))).toBeLessThanOrEqual(5);
  });

  it('uses quarter-second frames for short clips and caps long ones at 300', () => {
    expect(filmstripStep(10)).toBe(0.25);
    expect(filmstripStep(7200)).toBe(24);
  });

  it('finds the nearest ready frame', () => {
    const ready = [undefined, 1, undefined, undefined, undefined, 1];
    expect(nearestReady(ready, 0)).toBe(1);
    expect(nearestReady(ready, 3)).toBe(1);
    expect(nearestReady(ready, 4)).toBe(5);
    expect(nearestReady(ready, 99)).toBe(5);
    expect(nearestReady([undefined, undefined], 1)).toBe(-1);
  });
});
