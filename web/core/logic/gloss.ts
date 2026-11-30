import type { Gloss } from '../types';

/**
 * The header of a word's sheet: the short English translation in context.
 * Glosses stored before `translation` existed fall back to the first clause of `meaning`
 * ("the wall: here, the walls of…" -> "the wall"), at most six words. Never empty.
 */
export function glossTranslation(g: Pick<Gloss, 'translation' | 'meaning' | 'translit'>): string {
  const given = g.translation?.trim();
  if (given) return given;
  const clause = (g.meaning ?? '').split(/[:;,.—–(]|\s-\s/)[0].trim().split(/\s+/).filter(Boolean).slice(0, 6).join(' ');
  return clause || g.translit?.trim() || 'Meaning';
}
