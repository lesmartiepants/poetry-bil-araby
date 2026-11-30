import { useEffect, useRef, useState, type RefObject } from 'react';
import { markProgrammaticScroll } from '@components/navigation';

const READING_INSET = 16;
const MANUAL_SCROLL_GRACE_MS = 700;
const SCROLL_SETTLE_FALLBACK_MS = 100;
const SCROLL_BACK_MS = 900;
const SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ']);

/** Follow verse changes while listening, and give control back as soon as the reader scrolls. */
export function useReadAlongScroll(reader: RefObject<HTMLElement>, activeLine: number | null) {
  const [manualScroll, setManualScroll] = useState(false);
  const scroll = useRef<{ frame: number; target: number } | null>(null);
  const autoScrollY = useRef<number | null>(null);
  const returningToVerse = useRef(false);
  const playing = activeLine !== null;

  useEffect(() => {
    if (!playing) return;

    setManualScroll(false);
    autoScrollY.current = null;
    returningToVerse.current = false;
    const hasScrollEnd = 'onscrollend' in document;
    const heldKeys = new Set<string>();
    let touchHeld = false;
    let scrollbarHeld = false;
    let manual = false;
    let awaitingScrollEnd = false;
    let quietUntil = 0;
    let resumeTimer: number | undefined;
    const stopScroll = () => {
      if (scroll.current !== null) window.cancelAnimationFrame(scroll.current.frame);
      scroll.current = null;
    };
    const pause = () => {
      stopScroll();
      window.clearTimeout(resumeTimer);
      if (!manual) setManualScroll(true);
      manual = true;
    };
    const resumeWhenSettled = () => {
      if (!manual || touchHeld || scrollbarHeld || heldKeys.size || awaitingScrollEnd) return;
      window.clearTimeout(resumeTimer);
      const untilQuiet = Math.max(0, quietUntil - performance.now());
      resumeTimer = window.setTimeout(() => {
        manual = false;
        returningToVerse.current = true;
        setManualScroll(false);
      }, untilQuiet + MANUAL_SCROLL_GRACE_MS);
    };
    const onScroll = () => {
      // Every animation frame can emit a scroll event. Only external movement pauses follow.
      const fromFollow = window.scrollY === autoScrollY.current;
      autoScrollY.current = null;
      if (fromFollow) return;

      pause();
      awaitingScrollEnd = hasScrollEnd;
      // Older browsers can only infer the end of momentum from a quiet period.
      quietUntil = performance.now() + SCROLL_SETTLE_FALLBACK_MS;
      resumeWhenSettled();
    };
    const onScrollEnd = () => {
      if (!awaitingScrollEnd) return;
      awaitingScrollEnd = false;
      quietUntil = 0;
      resumeWhenSettled();
    };
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.deltaY === 0) return;
      pause();
      // At the page boundary a wheel gesture may not produce scroll events.
      quietUntil = performance.now() + SCROLL_SETTLE_FALLBACK_MS;
      resumeWhenSettled();
    };
    const onTouchStart = () => {
      touchHeld = true;
      pause();
    };
    const onTouchEnd = (event: TouchEvent) => {
      touchHeld = event.touches.length > 0;
      resumeWhenSettled();
    };
    const onMouseDown = (event: MouseEvent) => {
      // Some browsers expose scrollbar presses. Native scrollend handles the drag otherwise.
      const root = document.documentElement;
      const edge = root.clientLeft + root.clientWidth;
      if (event.button !== 0 || (event.clientX >= root.clientLeft && event.clientX < edge)) return;
      scrollbarHeld = true;
      pause();
    };
    const onMouseUp = () => {
      if (!scrollbarHeld) return;
      scrollbarHeld = false;
      resumeWhenSettled();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !SCROLL_KEYS.has(event.key)) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
      if (event.key === ' ' && target?.closest('button, a, [role="button"]')) return;
      heldKeys.add(event.key);
      pause();
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (heldKeys.delete(event.key)) resumeWhenSettled();
    };
    const onBlur = () => {
      touchHeld = false;
      scrollbarHeld = false;
      heldKeys.clear();
      awaitingScrollEnd = false;
      resumeWhenSettled();
    };
    document.addEventListener('scroll', onScroll, { passive: true });
    document.addEventListener('scrollend', onScrollEnd);
    window.addEventListener('wheel', onWheel, { passive: true });
    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    window.addEventListener('touchcancel', onTouchEnd, { passive: true });
    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.clearTimeout(resumeTimer);
      stopScroll();
      document.removeEventListener('scroll', onScroll);
      document.removeEventListener('scrollend', onScrollEnd);
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('touchcancel', onTouchEnd);
      window.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [playing]);

  useEffect(() => {
    if (activeLine === null || manualScroll) return;
    const returning = returningToVerse.current;
    returningToVerse.current = false;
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
    const move = (top: number) => {
      markProgrammaticScroll(300); // the read-along's own scrolls never move the tab bar or the dock
      const before = window.scrollY;
      window.scrollTo({ top, behavior: 'instant' });
      if (window.scrollY !== before) autoScrollY.current = window.scrollY;
    };
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      move(target);
      return;
    }

    // Use the same gradual start and stop across browsers, even for a catch-up scroll.
    const duration = returning || travel < 0 ? SCROLL_BACK_MS : Math.min(1_050, 550 + travel * 0.9);
    const started = performance.now();
    const animate = (now: number) => {
      const progress = Math.min(1, Math.max(0, (now - started) / duration));
      const eased = progress * progress * (3 - 2 * progress);
      move(start + travel * eased);
      scroll.current = progress < 1 ? { frame: window.requestAnimationFrame(animate), target } : null;
    };
    scroll.current = { frame: window.requestAnimationFrame(animate), target };
  }, [activeLine, manualScroll, reader]);
}
