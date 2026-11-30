import type { Gloss } from '../types';

/**
 * The header of a word's sheet: the short English translation in context.
 * The server regenerates glosses stored before `translation` existed, so a missing one is rare;
 * when it happens the transliteration holds the slot rather than a clipped clause. Never empty.
 */
export function glossTranslation(g: Pick<Gloss, 'translation' | 'translit'>): string {
  return g.translation?.trim() || g.translit?.trim() || 'Meaning';
}
