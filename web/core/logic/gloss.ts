import type { Gloss } from '../types';
import { transliterate } from './transliterate';

export function glossTransliteration(word: string, saved?: string): string {
  if (saved?.trim()) return saved.trim();
  const article = word.match(/^[اٱ]لْ(?=\p{Script=Arabic})/u);
  return article ? `al-${transliterate(word.slice(article[0].length))}` : transliterate(word);
}

/**
 * The header of a word's sheet: the short English translation in context.
 * For glosses saved before `translation` existed, use the transliteration or a generic heading;
 * the full saved meaning appears below.
 */
export function glossTranslation(g: Pick<Gloss, 'translation' | 'translit'>): string {
  return g.translation?.trim() || g.translit?.trim() || 'Meaning';
}
