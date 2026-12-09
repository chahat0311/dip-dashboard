// FILE: client/src/hooks/usePolling.js  (generic "call this every N ms" hook)
// Used by: useNotifications.js and pages that wait for background jobs (ticket parsing, manifest export).

import { useEffect, useRef } from 'react';

/** Calls `callback` every `intervalMs` while `enabled`. Waits for the previous call to finish first. */
export function usePolling(callback, { intervalMs, enabled }) {
  // Keep the latest callback in a ref so the timer always calls the newest version without restarting.
  const saved = useRef(callback);
  //   if (!enabled)
  // setTimeout chain (not setInterval) so a slow request never overlaps the next one. Stops on unmount.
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
