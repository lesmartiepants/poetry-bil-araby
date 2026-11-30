import { useEffect, useRef, type RefObject } from 'react';

const READING_INSET = 16;
const MANUAL_SCROLL_GRACE_MS = 3_000;
const SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ']);

/** Follow verse changes while listening, and give control back as soon as the reader scrolls. */
export function useReadAlongScroll(reader: RefObject<HTMLElement>, activeLine: number | null) {
  const manualUntil = useRef(0);
  const scrollTarget = useRef<number | null>(null);
  const playing = activeLine !== null;

  useEffect(() => {
    if (!playing) return;

    manualUntil.current = 0;
    const stopScroll = () => {
      if (scrollTarget.current !== null && Math.abs(window.scrollY - scrollTarget.current) > 1) {
        window.scrollTo({ top: window.scrollY, behavior: 'instant' });
      }
      scrollTarget.current = null;
    };
    const release = () => {
      manualUntil.current = performance.now() + MANUAL_SCROLL_GRACE_MS;
      stopScroll();
    };
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && event.deltaY !== 0) release();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !SCROLL_KEYS.has(event.key)) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
      if (event.key === ' ' && target?.closest('button, a, [role="button"]')) return;
      release();
    };
    window.addEventListener('wheel', onWheel, { passive: true });
    window.addEventListener('touchmove', release, { passive: true });
    window.addEventListener('keydown', onKey);
    return () => {
      stopScroll();
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('touchmove', release);
      window.removeEventListener('keydown', onKey);
    };
  }, [playing]);

  useEffect(() => {
    if (activeLine === null || performance.now() < manualUntil.current) return;
    const screen = reader.current;
    const verses = screen?.querySelector('.reader__verses');
    const active = verses?.querySelector(`[data-line="${activeLine}"]`);
    const last = verses?.querySelector('.verse:last-of-type');
    const player = screen?.querySelector('.player');
    if (!active || !last || !player) return;

    const viewport = window.visualViewport;
    const top = viewport?.offsetTop ?? 0;
    const bottom = Math.min(top + (viewport?.height ?? window.innerHeight), player.getBoundingClientRect().top) - READING_INSET;
    const midpoint = (top + bottom) / 2;
    const row = active.getBoundingClientRect();
    const distance = Math.min(row.top + row.height / 2 - midpoint, last.getBoundingClientRect().bottom - bottom);
    if (distance <= 1) return;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const target = window.scrollY + distance;
    scrollTarget.current = reducedMotion ? null : target;
    window.scrollTo({ top: target, behavior: reducedMotion ? 'instant' : 'smooth' });
  }, [activeLine, reader]);
}
