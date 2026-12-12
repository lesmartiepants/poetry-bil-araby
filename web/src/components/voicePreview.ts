// Voice previews (12.6): a clip per reciter shipped in public/voices, fetched only when you tap play.
// One shared audio element, so starting a clip stops the one before it.
import { useSyncExternalStore } from 'react';

let el: HTMLAudioElement | null = null;
let current: string | null = null;
const listeners = new Set<() => void>();
const set = (voice: string | null) => {
  current = voice;
  listeners.forEach((l) => l());
};

const element = () => {
  if (el) return el;
  el = new Audio();
  el.preload = 'none';
  const done = () => set(null);
  el.addEventListener('ended', done);
  el.addEventListener('error', done);
  return el;
};

export const previewUrl = (voice: string) => `${import.meta.env.BASE_URL}voices/${voice}.m4a`;

/** Plays the voice's clip, or stops it if it is the one playing. */
export function togglePreview(voice: string) {
  const a = element();
  if (current === voice) {
    a.pause();
    return set(null);
  }
  a.pause();
  a.src = previewUrl(voice);
  set(voice);
  a.play().catch(() => {
    if (current === voice) set(null);
  });
}

export function stopPreview() {
  if (!el) return;
  el.pause();
  set(null);
}

/** The voice whose clip is playing, or null. */
export function usePreviewing() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
}
