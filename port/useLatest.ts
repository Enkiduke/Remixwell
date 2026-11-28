import { useLayoutEffect, useRef, type RefObject } from 'react';

/**
 * Ref that always holds the value from the most recent committed render.
 * Lets long-lived callbacks (animation loops, async handlers) read current state without being re-created.
 */
export function useLatest<T>(value: T): RefObject<T> {
  const ref = useRef(value);
  useLayoutEffect(() => { ref.current = value; });
  return ref;
}
