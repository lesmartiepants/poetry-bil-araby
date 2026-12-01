export type WordState = 'past' | 'now' | 'future' | 'plain';

/**
 * How one Arabic word reads while listening. `wordAt` is the word being recited (-1: none yet; Infinity: the
 * line is already read; -2: not reached). With no word timings (`lineOnly`), the active line glows whole,
 * the same glow as a single active word.
 */
export function wordState(word: number, wordAt: number | undefined, active: boolean, lineOnly: boolean): WordState {
  if (wordAt === undefined) return 'plain';
  if (wordAt < 0) return active && lineOnly ? 'now' : 'plain';
  if (word < wordAt) return 'past';
  if (!active) return 'plain';
  return word === wordAt ? 'now' : 'future';
}
