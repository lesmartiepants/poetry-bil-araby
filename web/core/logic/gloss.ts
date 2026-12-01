import type { Gloss } from '../types';

/**
 * The header of a word's sheet: the short English translation in context.
 * For glosses saved before `translation` existed, use the transliteration or a generic heading;
 * the full saved meaning appears below.
 */
export function glossTranslation(g: Pick<Gloss, 'translation' | 'translit'>): string {
  return g.translation?.trim() || g.translit?.trim() || 'Meaning';
}
