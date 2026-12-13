import { readJSON, writeJSON } from '@core/storage';

/**
 * Experiments that ship off and are switched on per device, for trying and A/B testing a design.
 * Turn one on with `?flags=readerHeart` (several: `?flags=a,b`), off with `?flags=-readerHeart`.
 * The choice is remembered on the device, so it survives navigation and reloads.
 *
 * readerHeart: the heart beside Play (PR #881). Off: Keep lives in the mark's menu and the voice caret on the player.
 */
export type Flag = 'readerHeart';
const KEY = 'pba.flags';

function load(): Record<string, boolean> {
  const saved = readJSON<Record<string, boolean>>(KEY, {});
  if (typeof window === 'undefined') return saved;
  const asked = new URLSearchParams(window.location.search).get('flags');
  if (!asked) return saved;
  const next = { ...saved };
  for (const raw of asked.split(',').map((s) => s.trim()).filter(Boolean)) {
    if (raw.startsWith('-')) delete next[raw.slice(1)];
    else next[raw] = true;
  }
  writeJSON(KEY, next);
  return next;
}

const flags = load();
export const flag = (name: Flag): boolean => flags[name] === true;
