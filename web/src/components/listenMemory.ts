// Listening across a tab switch. Leaving a poem stops the sound (the engine owns one audio element), but the
// place is remembered for this session: coming back shows the player paused at that line, with Resume.
// Only one poem is remembered; opening a different poem forgets it.
export interface ListenMemory { poemId: string; line: number; voice: string }

const KEY = 'listen.memory';

export function rememberListening(m: ListenMemory) {
  try { sessionStorage.setItem(KEY, JSON.stringify(m)); } catch { /* blocked */ }
}

function read(): ListenMemory | null {
  try { return JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as ListenMemory | null; } catch { return null; }
}

export function recallListening(poemId: string): ListenMemory | null {
  const m = read();
  return m && m.poemId === poemId && Number.isFinite(m.line) ? m : null;
}

export function forgetListening() {
  try { sessionStorage.removeItem(KEY); } catch { /* blocked */ }
}

/** Opening a different poem clears the memory of this one. */
export function forgetUnless(poemId: string) {
  const m = read();
  if (m && m.poemId !== poemId) forgetListening();
}

const scrollKey = (poemId: string) => `reader.y.${poemId}`;
/** Where a poem was scrolled to, so a reload lands there. */
export function saveReaderScroll(poemId: string, y: number) {
  try { sessionStorage.setItem(scrollKey(poemId), String(Math.round(y))); } catch { /* blocked */ }
}
export function readReaderScroll(poemId: string): number {
  try { return Number(sessionStorage.getItem(scrollKey(poemId))) || 0; } catch { return 0; }
}
