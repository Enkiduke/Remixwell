/** UI time only needs to move a few times per second; the canvas reads the engine clock directly every frame. */
const UI_PUBLISH_INTERVAL_MS = 100;

/**
 * Tiny external store holding the playhead position for the UI.
 *
 * Keeping the time out of React state means a playing track re-renders only the components that display it
 * (via `usePlaybackTime`), instead of re-rendering the whole app on every animation frame.
 */
export class PlaybackClock {
  private time = 0;
  private lastPublishedAt = -Infinity;
  private listeners = new Set<() => void>();

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  readonly getSnapshot = () => this.time;

  /** Throttled update for the animation loop. */
  tick(time: number, now: number) {
    if (now - this.lastPublishedAt >= UI_PUBLISH_INTERVAL_MS) this.set(time, now);
  }

  /** Immediate update for user-driven changes such as seeking or resetting. */
  set(time: number, now = performance.now()) {
    this.lastPublishedAt = now;
    if (time === this.time) return;
    this.time = time;
    for (const listener of this.listeners) listener();
  }
}
