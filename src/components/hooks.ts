import { useCallback, useEffect, useRef, useState } from 'react';
import { useStudio } from '../state/store';

/** Ticking clock while `active` (for elapsed timers). */
export function useNow(active: boolean, intervalMs = 250): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [active, intervalMs]);
  return now;
}

/**
 * Coalesce a run of edits (slider drags, typing) into one undo step.
 * begin() is idempotent; end() only fires if begin() was called.
 */
export function useGesture(): { begin: () => void; end: () => void } {
  const open = useRef(false);
  const begin = useCallback(() => {
    if (open.current) return;
    open.current = true;
    useStudio.getState().beginGesture();
  }, []);
  const end = useCallback(() => {
    if (!open.current) return;
    open.current = false;
    useStudio.getState().endGesture();
  }, []);
  useEffect(() => end, [end]);
  return { begin, end };
}
