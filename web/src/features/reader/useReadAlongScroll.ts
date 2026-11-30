import { useEffect, useRef, type RefObject } from 'react';

const READING_INSET = 16;
const MANUAL_SCROLL_GRACE_MS = 1_500;
const SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ']);

/** Follow verse changes while listening, and give control back as soon as the reader scrolls. */
export function useReadAlongScroll(reader: RefObject<HTMLElement>, activeLine: number | null) {
  const manualUntil = useRef(0);
  const scroll = useRef<{ frame: number; target: number } | null>(null);
  const playing = activeLine !== null;

  useEffect(() => {
    if (!playing) return;

    manualUntil.current = 0;
    const stopScroll = () => {
      if (scroll.current !== null) window.cancelAnimationFrame(scroll.current.frame);
      scroll.current = null;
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

    const start = window.scrollY;
    const target = start + distance;
    if (scroll.current !== null) {
      if (Math.abs(scroll.current.target - target) <= 1) return;
      window.cancelAnimationFrame(scroll.current.frame);
      scroll.current = null;
    }
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      window.scrollTo({ top: target, behavior: 'instant' });
      return;
    }

    // Use the same gradual start and stop across browsers, even for a catch-up scroll.
    const duration = Math.min(1_050, 550 + distance * 0.9);
    const started = performance.now();
    const animate = (now: number) => {
      const progress = Math.min(1, Math.max(0, (now - started) / duration));
      const eased = progress * progress * (3 - 2 * progress);
      window.scrollTo({ top: start + distance * eased, behavior: 'instant' });
      scroll.current = progress < 1 ? { frame: window.requestAnimationFrame(animate), target } : null;
    };
    scroll.current = { frame: window.requestAnimationFrame(animate), target };
  }, [activeLine, reader]);
}
