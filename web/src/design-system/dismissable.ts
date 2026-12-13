// Shared behaviour of everything that sits over a page (sheets, the share screen, the actions fan):
//  - it is a history entry, so the system back closes it and the page underneath stays where it was;
//  - the page does not scroll behind it;
//  - focus returns to what opened it;
//  - Escape closes it.
// Closing is always "the owner stops rendering it": the hook then pops its own history entry, so no
// stale entry is left behind. A close that arrives from the system back is already popped.
import { useEffect, useRef } from 'react';

const stack: string[] = [];
// Entries already being popped. A StrictMode remount keeps the overlay's id, so two cleanups can both see the
// entry as theirs before the first back lands, and the second back leaves the page. Pop each entry once.
const popping = new Set<string>();
if (typeof window !== 'undefined') window.addEventListener('popstate', () => popping.clear());
let locks = 0;
let lockedAt = 0;

function lockScroll() {
  if (locks++ === 0) {
    lockedAt = window.scrollY;
    document.documentElement.style.overflow = 'hidden';
  }
}
function unlockScroll() {
  if (--locks > 0) return;
  locks = 0;
  document.documentElement.style.overflow = '';
  if (window.scrollY !== lockedAt) window.scrollTo(0, lockedAt);
}

export function useDismissable(onClose: () => void, opts: { scrollLock?: boolean } = {}) {
  const { scrollLock = true } = opts;
  const id = useRef('');
  if (!id.current) id.current = Math.random().toString(36).slice(2);
  const close = useRef(onClose);
  close.current = onClose;
  const alive = useRef(false);
  const opener = useRef<HTMLElement | null>(null);

  useEffect(() => {
    alive.current = true;
    const mine = id.current;
    // Kept across a StrictMode remount, when the sheet itself may already hold focus.
    if (!opener.current && document.activeElement instanceof HTMLElement) opener.current = document.activeElement;
    stack.push(mine);
    const own = () => (history.state as { sheet?: string } | null)?.sheet === mine;
    // StrictMode runs this effect twice; the entry from the first run is reused.
    // An overlay handing over to another (the fan to Insights) reuses the entry the first one left.
    const cur = (history.state as { sheet?: string } | null)?.sheet;
    if (cur !== mine) {
      const next = { ...(history.state ?? {}), sheet: mine };
      if (cur && !stack.includes(cur)) history.replaceState(next, '', location.href);
      else history.pushState(next, '', location.href);
    }
    let closing = false;
    const dismiss = () => { if (!closing) { closing = true; close.current(); } };
    const onPop = () => { if (!own()) dismiss(); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && stack[stack.length - 1] === mine) dismiss(); };
    window.addEventListener('popstate', onPop);
    window.addEventListener('keydown', onKey);
    if (scrollLock) lockScroll();
    return () => {
      alive.current = false;
      stack.splice(stack.lastIndexOf(mine), 1);
      window.removeEventListener('popstate', onPop);
      window.removeEventListener('keydown', onKey);
      if (scrollLock) unlockScroll();
      // Settle after a possible StrictMode remount; pop our entry only if we are still on it.
      setTimeout(() => {
        if (alive.current) return;
        if (own() && !popping.has(mine)) {
          popping.add(mine);
          history.back();
        }
        const o = opener.current;
        // An overlay that handed over to another (the mark's menu to the reciter) leaves focus where the new one put it.
        const a = document.activeElement;
        const free = !a || a === document.body || !document.contains(a);
        if (o && document.contains(o) && free) o.focus({ preventScroll: true });
      }, 0);
    };
  }, [scrollLock]);
}
