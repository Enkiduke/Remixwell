import { describe, expect, it } from 'vitest';
import { TIMELINE_ORIGIN, clientToContentX, scrollToKeep, timeToX, xToTime } from './timelineScale';

describe('timeline time <-> x', () => {
  it('puts time 0 at the origin at every zoom', () => {
    for (const zoom of [4, 40, 400]) expect(timeToX(0, zoom)).toBe(TIMELINE_ORIGIN);
  });

  it('round-trips at several zoom levels', () => {
    for (const zoom of [4, 12.5, 40, 133.3, 400]) {
      for (const t of [0, 0.25, 1, 61.7, 277]) expect(xToTime(timeToX(t, zoom), zoom)).toBeCloseTo(t, 9);
    }
  });

  it('clamps left of the origin to 0', () => {
    expect(xToTime(0, 40)).toBe(0);
    expect(xToTime(TIMELINE_ORIGIN - 5, 40)).toBe(0);
  });

  it('maps a pointer through scroll', () => {
    // Scroller at clientX 100, scrolled 250 px: a pointer at clientX 166 is content x 316 = 7.5 s at 40 px/s.
    const x = clientToContentX(166, 100, 250);
    expect(x).toBe(316);
    expect(xToTime(x, 40)).toBeCloseTo(7.5);
  });

  it('keeps the anchored time under the pointer when zooming', () => {
    const viewportX = 300;
    const scroll = scrollToKeep(20, 80, viewportX);
    expect(xToTime(clientToContentX(viewportX, 0, scroll), 80)).toBeCloseTo(20);
  });
});
