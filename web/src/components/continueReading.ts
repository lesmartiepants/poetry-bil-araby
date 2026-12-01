// Continue reading (#820): the unfinished place kept for each tab (Journey, Explore, Library). A tiny external store so the
// strips and the hero follow it live, in this tab and in others (storage events). Signed in, the places follow the account.
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { api } from '@core/api';
import { useAccount } from '@core/hooks';
import {
  TABS, clearPoem, clearTab, mergeSlots, parseSlot, parseSlots, putPlace,
  type ContinuePlace, type Slot, type Slots, type Tab,
} from '@core/logic/continueReading';
import type { TabKey } from './navigation';

export type { ContinuePlace, Slot, Tab };
const KEY = 'continue.reading';
const DEVICE_KEY = 'device.id';
const listeners = new Set<() => void>();

/** The tab whose slot a reader visit writes to. Anything that is not one of the three (You) counts as Explore. */
export const slotTab = (k: TabKey): Tab => (k === 'journey' || k === 'library' ? k : 'explore');

let deviceId: string | undefined;
/** Random, made on first use, and kept on this device so a saved place knows where it was left. */
export function deviceOf(): string {
  if (deviceId) return deviceId;
  try { deviceId = localStorage.getItem(DEVICE_KEY) ?? undefined; } catch { /* blocked */ }
  if (!deviceId) {
    deviceId = Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
    try { localStorage.setItem(DEVICE_KEY, deviceId); } catch { /* blocked */ }
  }
  return deviceId;
}

let lastRaw: string | null | undefined;
let lastSlots: Slots = {};

function read(): Slots {
  let raw: string | null = null;
  try { raw = localStorage.getItem(KEY); } catch { /* blocked */ }
  if (raw !== lastRaw) {
    lastRaw = raw;
    try { lastSlots = raw ? parseSlots(JSON.parse(raw)) : {}; } catch { lastSlots = {}; }
  }
  return lastSlots;
}
function write(slots: Slots) {
  try { localStorage.setItem(KEY, JSON.stringify(slots)); } catch { /* blocked */ }
  listeners.forEach((l) => l());
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  const onStorage = (e: StorageEvent) => { if (e.key === KEY || e.key === null) cb(); };
  window.addEventListener('storage', onStorage);
  return () => { listeners.delete(cb); window.removeEventListener('storage', onStorage); };
}

/** The place to offer on a tab, or null. */
export function useContinueReading(tab: Tab): Slot | null {
  return useSyncExternalStore(subscribe, () => {
    const s = read()[tab];
    return s && !s.cleared ? s : null;
  }, () => null);
}

/** Writes the new slots, then tells the account about every tab that changed (fire and forget). */
function commit(next: Slots) {
  const before = read();
  write(next);
  for (const tab of TABS) if (next[tab] !== before[tab] && next[tab]) push(tab, next[tab]!);
}
function push(tab: Tab, slot: Slot) {
  try { void api.places.set(tab, slot).catch(() => { /* the next sync tries again */ }); } catch { /* nothing to sync with */ }
}

/** Leaving a poem unfinished: it becomes this tab's place, and leaves any other tab it was in. */
export function rememberPlace(tab: Tab, place: ContinuePlace) {
  commit(putPlace(read(), tab, { ...place, device: deviceOf() }));
}

/** Dismisses one tab's place. */
export function forgetPlace(tab: Tab) {
  commit(clearTab(read(), tab, Date.now()));
}

/** The end of a poem came into view: it is finished, so no tab keeps it. */
export function finishPoem(poemId: string) {
  const before = read();
  const next = clearPoem(before, poemId, Date.now());
  if (TABS.some((t) => next[t] !== before[t])) commit(next);
}

/** Signing out takes the account's places off this device. */
export function clearLocalPlaces() {
  try { localStorage.removeItem(KEY); } catch { /* blocked */ }
  lastRaw = undefined;
  listeners.forEach((l) => l());
}

let syncing = false;
let again = false;
/** Newest place wins per tab, local against the account's; whatever this device is ahead on goes up. */
export async function syncPlaces(): Promise<void> {
  if (syncing) { again = true; return; } // a sign-in during a sync asks for one more pass
  syncing = true;
  try {
    const remote: Slots = {};
    for (const r of await api.places.get()) {
      const slot = parseSlot(r);
      if (slot && TABS.includes(r.tab)) remote[r.tab] = slot;
    }
    const local = read();
    const { slots, push: ahead } = mergeSlots(local, remote);
    if (TABS.some((t) => slots[t] !== local[t])) write(slots);
    for (const tab of ahead) if (slots[tab]) push(tab, slots[tab]!);
  } catch { /* offline or signed out: the local places stand */ } finally {
    syncing = false;
    if (again) { again = false; void syncPlaces(); }
  }
}

/** Keeps the places in step with the account: on start, on sign-in, when the tab comes back, and clears them on sign-out. Render once. */
export function useSyncPlaces() {
  const signedIn = useAccount().data?.signedIn;
  const was = useRef<boolean>();
  useEffect(() => {
    if (signedIn === undefined) return;
    if (was.current && !signedIn) clearLocalPlaces();
    if (signedIn) void syncPlaces();
    was.current = signedIn;
  }, [signedIn]);
  useEffect(() => {
    void syncPlaces();
    const onVisible = () => { if (document.visibilityState === 'visible') void syncPlaces(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);
}
