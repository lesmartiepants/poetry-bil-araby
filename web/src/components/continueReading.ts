// Continue reading (#820): the one unfinished place kept on this device. A tiny external store so the strip and the hero
// follow it live, in this tab and in others (storage events).
import { useSyncExternalStore } from 'react';
import { parsePlace, type ContinuePlace } from '@core/logic/continueReading';

export type { ContinuePlace };
const KEY = 'continue.reading';
const listeners = new Set<() => void>();

let lastRaw: string | null | undefined;
let lastPlace: ContinuePlace | null = null;

function snapshot(): ContinuePlace | null {
  let raw: string | null = null;
  try { raw = localStorage.getItem(KEY); } catch { /* blocked */ }
  if (raw !== lastRaw) {
    lastRaw = raw;
    try { lastPlace = raw ? parsePlace(JSON.parse(raw)) : null; } catch { lastPlace = null; }
  }
  return lastPlace;
}

const emit = () => listeners.forEach((l) => l());
function subscribe(cb: () => void) {
  listeners.add(cb);
  const onStorage = (e: StorageEvent) => { if (e.key === KEY || e.key === null) cb(); };
  window.addEventListener('storage', onStorage);
  return () => { listeners.delete(cb); window.removeEventListener('storage', onStorage); };
}

/** The place to offer, or null. */
export const useContinueReading = () => useSyncExternalStore(subscribe, snapshot, () => null);

export function rememberPlace(place: ContinuePlace) {
  try { localStorage.setItem(KEY, JSON.stringify(place)); } catch { /* blocked */ }
  emit();
}

/** Clears the place. With a poem id, only when the place is that poem's (finishing another poem leaves it alone). */
export function forgetPlace(poemId?: string) {
  if (poemId !== undefined && snapshot()?.poemId !== poemId) return;
  try { localStorage.removeItem(KEY); } catch { /* blocked */ }
  emit();
}
