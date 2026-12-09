// The reader's URL carries the voice and the recitation source (?voice=Orus&source=auto), so a copied or shared link
// plays the way the sender heard it. Opening such a link applies them for this visit only: the recipient's saved
// settings are untouched until they pick a voice or a source themselves, which drops the link's choice.
import { RECITATION_SOURCES, type Prefs, type RecitationSource } from '../types';
import { VOICES } from '../voices';

export type VoiceChoice = { voice?: string; recitationSource?: RecitationSource };

/** Valid `voice` / `source` from a query string; names match case-insensitively, anything else is ignored. */
export function parseVoiceParams(search: string): VoiceChoice {
  const q = new URLSearchParams(search);
  const out: VoiceChoice = {};
  const v = q.get('voice')?.toLowerCase();
  const voice = v ? VOICES.find(({ name }) => name.toLowerCase() === v)?.name : undefined;
  if (voice) out.voice = voice;
  const s = q.get('source')?.toLowerCase() as RecitationSource | undefined;
  if (s && RECITATION_SOURCES.includes(s)) out.recitationSource = s;
  return out;
}

/** `url` with `voice` and `source` set (other parameters and the hash kept). */
export function withVoiceParams(url: string, voice: string, source: RecitationSource): string {
  const u = new URL(url);
  u.searchParams.set('voice', voice);
  u.searchParams.set('source', source);
  return u.toString();
}

/** Prefs with the link's choice on top. */
export function applyVoiceChoice(prefs: Prefs, choice: VoiceChoice): Prefs {
  if (!choice.voice && !choice.recitationSource) return prefs;
  return { ...prefs, ...choice };
}

// This visit's choice from the opening link. A tiny external store so React re-renders when it changes.
let current: VoiceChoice = {};
const listeners = new Set<() => void>();
export const linkVoice = {
  get: () => current,
  set(next: VoiceChoice) {
    current = next;
    listeners.forEach((f) => f());
  },
  /** The listener picked a voice or a source: their own choice wins from now on. */
  drop(patch: Partial<Prefs>) {
    const next = { ...current };
    if ('voice' in patch) delete next.voice;
    if ('recitationSource' in patch) delete next.recitationSource;
    if (next.voice !== current.voice || next.recitationSource !== current.recitationSource) linkVoice.set(next);
  },
  subscribe(f: () => void) {
    listeners.add(f);
    return () => {
      listeners.delete(f);
    };
  },
};
