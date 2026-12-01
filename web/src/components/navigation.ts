// Navigation rules in one place (see BUILD-SPEC "Navigation rules").
//  1. Back pops, never pushes: goBack() uses history.back() when the previous entry is in the app.
//  2. Tabs are stacks: each tab remembers its last location and scroll for this session.
//  3. The reader belongs to the tab that opened it.
// Every history entry the app creates carries a depth stamp in history.state, so "is the previous
// entry ours?" never depends on history.length (which counts other sites' pages).
import { useCallback, useEffect } from 'react';
import { useLocation, useSearch } from 'wouter';

type Stamp = { depth: number; owner?: TabKey };
export type TabKey = 'journey' | 'explore' | 'library' | 'you';

export const TAB_ROOTS: Record<TabKey, string> = { journey: '/journey', explore: '/explore', library: '/library', you: '/you' };
const TAB_MATCH: Record<TabKey, string[]> = {
  journey: ['/journey', '/welcome'],
  explore: ['/explore', '/poet', '/collection', '/search'],
  library: ['/library'],
  you: ['/you'],
};

const BASE = (import.meta.env.BASE_URL ?? '/').replace(/\/$/, '');
const HASH = import.meta.env.VITE_HASH_ROUTER === '1';

/** The app-relative location (path + search) of a browser URL. */
function appLocation(url: URL): { path: string; search: string } {
  if (HASH) {
    const h = url.hash.replace(/^#/, '') || '/';
    const [path, ...rest] = h.split('?');
    return { path: path || '/', search: rest.length ? `?${rest.join('?')}` : '' };
  }
  const p = url.pathname.startsWith(BASE) ? url.pathname.slice(BASE.length) : url.pathname;
  return { path: p || '/', search: url.search };
}

const stampOf = (s: unknown): Stamp | undefined => (s && typeof s === 'object' ? (s as { __nav?: Stamp }).__nav : undefined);
const depthOf = (s: unknown) => stampOf(s)?.depth ?? 0;

export function tabOfPath(path: string, search = ''): TabKey | null {
  if (path === '/search' && new URLSearchParams(search).get('from') === 'library') return 'library';
  for (const k of Object.keys(TAB_MATCH) as TabKey[]) if (TAB_MATCH[k].some((m) => path === m || path.startsWith(`${m}/`))) return k;
  return null;
}

const isReader = (path: string) => path.startsWith('/p/');

/** The tab that opened the reader at the current entry (Explore on direct entry). */
export function readerOwner(): TabKey {
  return stampOf(history.state)?.owner ?? 'explore';
}

let installed = false;
/** Stamp every pushState/replaceState with a depth, and the reader with its owning tab. Idempotent. */
export function installNavigation() {
  if (installed || typeof history === 'undefined') return;
  installed = true;
  if (!stampOf(history.state)) history.replaceState({ ...(history.state ?? {}), __nav: { depth: 0 } }, '');
  for (const method of ['pushState', 'replaceState'] as const) {
    const original = history[method].bind(history);
    history[method] = (state: unknown, title: string, url?: string | URL | null) => {
      const cur = appLocation(new URL(location.href));
      const base = (state && typeof state === 'object' ? state : {}) as Record<string, unknown>;
      const prev = stampOf(history.state);
      let owner = stampOf(base)?.owner;
      if (!owner && url) {
        const next = appLocation(new URL(String(url), location.href));
        if (isReader(next.path)) owner = isReader(cur.path) ? readerOwner() : tabOfPath(cur.path, cur.search) ?? readerOwner();
      }
      const depth = method === 'pushState' ? depthOf(history.state) + 1 : prev?.depth ?? 0;
      return original({ ...base, __nav: { depth, ...(owner ? { owner } : {}) } }, title, url);
    };
  }
}

/** True when the entry before this one was created by this app. */
export const canGoBack = () => depthOf(history.state) > 0;

/** Back pops when it can; arriving cold (external link, new tab) it replaces with the logical parent. */
export function useGoBack() {
  const [, nav] = useLocation();
  return useCallback((parent: string) => {
    if (canGoBack()) history.back();
    else nav(parent, { replace: true });
  }, [nav]);
}

// ---- Tab memory -------------------------------------------------------------------------------

type Memory = { loc?: string; y?: number };
const KEY = (t: TabKey) => `nav.tab.${t}`;

function read(t: TabKey): Memory {
  try { return JSON.parse(sessionStorage.getItem(KEY(t)) ?? '{}') as Memory; } catch { return {}; }
}
function write(t: TabKey, m: Memory) {
  try { sessionStorage.setItem(KEY(t), JSON.stringify(m)); } catch { /* blocked */ }
}

/** The tab a location lights: the reader belongs to its owner. */
export function activeTab(path: string, search: string): TabKey | null {
  return isReader(path) ? readerOwner() : tabOfPath(path, search);
}

let restoring = false;
let programmaticUntil = 0;
/** Scrolls the app makes itself (restoring a position, following the voice) say so, so they never move the bars. */
export function markProgrammaticScroll(ms = 700) { programmaticUntil = performance.now() + ms; }
/** A hand on the page ends the app's own scroll at once. */
export function endProgrammaticScroll() { programmaticUntil = 0; restoring = false; }
export const isProgrammaticScroll = () => restoring || performance.now() < programmaticUntil;

let cancelRestore: (() => void) | undefined;

export function restoreScroll(y: number) {
  cancelRestore?.();
  if (y <= 0) { restoring = false; return; }
  restoring = true;
  const started = performance.now();
  let raf = 0;
  const stop = () => {
    cancelAnimationFrame(raf);
    removeEventListener('wheel', stop);
    removeEventListener('touchstart', stop);
    removeEventListener('keydown', stop);
    restoring = false;
    cancelRestore = undefined;
  };
  cancelRestore = stop;
  addEventListener('wheel', stop, { passive: true });
  addEventListener('touchstart', stop, { passive: true });
  addEventListener('keydown', stop);
  // Wait for the page to be tall enough to hold the saved position (content renders after data arrives).
  const tick = () => {
    const room = document.documentElement.scrollHeight - innerHeight;
    if (room >= y) { markProgrammaticScroll(); scrollTo(0, y); stop(); return; }
    if (performance.now() - started > 2500) { markProgrammaticScroll(); scrollTo(0, Math.max(0, room)); stop(); return; }
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
}

const quiet = (search: string) => {
  const p = new URLSearchParams(search);
  p.delete('welcome'); // the one-off greeting is not a place to come back to
  const q = p.toString();
  return q ? `?${q}` : '';
};

/** Remembers each tab's location and scroll. Render once, inside the Router. */
export function useTabMemory() {
  const [loc] = useLocation();
  const search = useSearch();
  useEffect(() => {
    const here = appLocation(new URL(location.href));
    const t = activeTab(here.path, here.search);
    if (!t || here.path === '/welcome') return;
    const stored = `${here.path}${quiet(here.search)}`;
    const prev = read(t);
    write(t, prev.loc === stored ? prev : { loc: stored, y: 0 });
  }, [loc, search]);
  useEffect(() => {
    let timer: number | undefined;
    const save = () => {
      timer = undefined;
      if (restoring) return;
      const here = appLocation(new URL(location.href));
      const t = activeTab(here.path, here.search);
      if (t && here.path !== '/welcome') write(t, { ...read(t), y: Math.round(scrollY) });
    };
    const onScroll = () => { if (timer === undefined) timer = window.setTimeout(save, 120); };
    addEventListener('scroll', onScroll, { passive: true });
    addEventListener('pagehide', save);
    return () => { removeEventListener('scroll', onScroll); removeEventListener('pagehide', save); window.clearTimeout(timer); };
  }, []);
}

const atRoot = (t: TabKey, path: string, search: string) => path === TAB_ROOTS[t] && !quiet(search);

/** What tapping a tab does. Never pushes a duplicate entry. */
export function useTabPress() {
  const [, nav] = useLocation();
  return useCallback((tab: TabKey) => {
    const here = appLocation(new URL(location.href));
    const current = activeTab(here.path, here.search);
    if (tab === current) {
      if (atRoot(tab, here.path, here.search)) {
        markProgrammaticScroll(900);
        scrollTo({ top: 0, behavior: 'smooth' });
      } else {
        write(tab, { loc: TAB_ROOTS[tab], y: 0 });
        nav(TAB_ROOTS[tab]);
        requestAnimationFrame(() => scrollTo(0, 0));
      }
      return;
    }
    if (current) write(current, { ...read(current), y: Math.round(scrollY) });
    const m = read(tab);
    // If the other stack points to this poem, switch to its tab root so the tap leaves the reader.
    const samePoem = isReader(here.path) && m.loc?.split('?')[0] === here.path;
    const destination = samePoem ? TAB_ROOTS[tab] : m.loc ?? TAB_ROOTS[tab];
    // A resumed reader belongs to the selected stack, even when switching from a different tab.
    const state = isReader(destination) ? { __nav: { owner: tab } } : undefined;
    nav(destination, { state });
    if (!samePoem && m.y) restoreScroll(m.y);
    else requestAnimationFrame(() => scrollTo(0, 0));
  }, [nav]);
}
