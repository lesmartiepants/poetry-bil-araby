import { useEffect, useRef, useState, type RefObject } from 'react';
import { markProgrammaticScroll } from '@components/navigation';

const READING_INSET = 16;
const MANUAL_SCROLL_GRACE_MS = 1_500;
const SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ']);

/** Follow verse changes while listening, and give control back as soon as the reader scrolls. */
export function useReadAlongScroll(reader: RefObject<HTMLElement>, activeLine: number | null) {
  const [manualScroll, setManualScroll] = useState(false);
  const scroll = useRef<{ frame: number; target: number } | null>(null);
  const playing = activeLine !== null;

  useEffect(() => {
    if (!playing) return;

    setManualScroll(false);
    let resumeTimer: number | undefined;
    const stopScroll = () => {
      if (scroll.current !== null) window.cancelAnimationFrame(scroll.current.frame);
      scroll.current = null;
    };
    const release = () => {
      stopScroll();
      setManualScroll(true);
      window.clearTimeout(resumeTimer);
      resumeTimer = window.setTimeout(() => setManualScroll(false), MANUAL_SCROLL_GRACE_MS);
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
      window.clearTimeout(resumeTimer);
      stopScroll();
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('touchmove', release);
      window.removeEventListener('keydown', onKey);
    };
  }, [playing]);

  useEffect(() => {
    if (activeLine === null || manualScroll) return;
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
    const highlighted = active.querySelector('.verse__ar')?.getBoundingClientRect() ?? row;
    const towardMidpoint = row.top + row.height / 2 - midpoint;
    const distance = highlighted.bottom <= top + READING_INSET
      ? towardMidpoint
      : Math.max(0, Math.min(towardMidpoint, last.getBoundingClientRect().bottom - bottom));

    const start = window.scrollY;
    const target = Math.max(0, start + distance);
    const travel = target - start;
    if (Math.abs(travel) <= 1) return;
    if (scroll.current !== null) {
      if (Math.abs(scroll.current.target - target) <= 1) return;
      window.cancelAnimationFrame(scroll.current.frame);
      scroll.current = null;
    }
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      markProgrammaticScroll(300); // the read-along's own scrolls never move the tab bar or the dock
      window.scrollTo({ top: target, behavior: 'instant' });
      return;
    }

    // Use the same gradual start and stop across browsers, even for a catch-up scroll.
    const duration = Math.min(1_050, 550 + Math.abs(travel) * 0.9);
    const started = performance.now();
    const animate = (now: number) => {
      const progress = Math.min(1, Math.max(0, (now - started) / duration));
      const eased = progress * progress * (3 - 2 * progress);
      markProgrammaticScroll(300);
      window.scrollTo({ top: start + travel * eased, behavior: 'instant' });
      scroll.current = progress < 1 ? { frame: window.requestAnimationFrame(animate), target } : null;
    };
    scroll.current = { frame: window.requestAnimationFrame(animate), target };
  }, [activeLine, manualScroll, reader]);
}
