import { describe, expect, it, vi } from 'vitest';
import { PlaybackClock } from './PlaybackClock';

describe('PlaybackClock', () => {
  it('throttles animation-loop ticks but publishes user-driven changes immediately', () => {
    const clock = new PlaybackClock();
    const listener = vi.fn();
    clock.subscribe(listener);

    clock.tick(1, 1000);
    clock.tick(1.016, 1016);
    clock.tick(1.033, 1033);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(clock.getSnapshot()).toBe(1);

    clock.tick(1.12, 1120);
    expect(listener).toHaveBeenCalledTimes(2);
    expect(clock.getSnapshot()).toBe(1.12);

    clock.set(30, 1121);
    expect(listener).toHaveBeenCalledTimes(3);
    expect(clock.getSnapshot()).toBe(30);
  });

  it('does not notify when the time has not changed', () => {
    const clock = new PlaybackClock();
    const listener = vi.fn();
    clock.subscribe(listener);
    clock.set(5, 0);
    clock.set(5, 1);
    clock.tick(5, 500);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('stops notifying after unsubscribe', () => {
    const clock = new PlaybackClock();
    const listener = vi.fn();
    const unsubscribe = clock.subscribe(listener);
    unsubscribe();
    clock.set(2, 0);
    expect(listener).not.toHaveBeenCalled();
  });
});
