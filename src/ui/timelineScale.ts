/**
 * The timeline's one time <-> x mapping. Every track, the ruler, the playhead, seams, drop markers, scrubbing, zoom
 * anchoring and auto-scroll go through these, so they share a single origin.
 *
 * "Content x" is measured from the left edge of `.timeline-content` (which has no padding of its own): time 0 sits at
 * `TIMELINE_ORIGIN` so the first clip's edge and the "0:00" label aren't flush against the panel border.
 */
export const TIMELINE_ORIGIN = 16;

/** Content x of a time, in pixels. */
export const timeToX = (time: number, zoom: number) => TIMELINE_ORIGIN + time * zoom;

/** Time at a content x (never negative). */
export const xToTime = (x: number, zoom: number) => Math.max(0, (x - TIMELINE_ORIGIN) / zoom);

/** Content x under a pointer, given the scroll container's left edge and scroll position. */
export const clientToContentX = (clientX: number, scrollerLeft: number, scrollLeft: number) => clientX - scrollerLeft + scrollLeft;

/** Scroll position that keeps `time` under the same viewport x after a zoom change. */
export const scrollToKeep = (time: number, zoom: number, viewportX: number) => Math.max(0, timeToX(time, zoom) - viewportX);
