// Repeats a callback on a timer while enabled (ticket parsing, export jobs, the bell). Never overlaps two calls.
import { useEffect, useRef } from 'react';

/** Calls `callback` every `intervalMs` while `enabled`. Waits for the previous call to finish first. */
export function usePolling(callback, { intervalMs, enabled }) {
  const saved = useRef(callback);
  useEffect(() => { saved.current = callback; }, [callback]);

  useEffect(() => {
    if (!enabled) return undefined;
    let cancelled = false;
    let timer;
    const tick = async () => {
      try {
        await saved.current();
      } catch {
        /* a failed poll is retried on the next tick */
      }
      if (!cancelled) timer = setTimeout(tick, intervalMs);
    };
    timer = setTimeout(tick, intervalMs);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [enabled, intervalMs]);
}
