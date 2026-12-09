import { describe, expect, it } from 'vitest';
import { glossTranslation, glossTransliteration } from './gloss';

describe('glossTranslation', () => {
  it('uses the translation when the gloss has one', () => {
    expect(glossTranslation({ translation: ' the dwellings ', translit: 'y' })).toBe('the dwellings');
  });
  it('shows the transliteration, never a clause of the meaning, when the translation is missing', () => {
    expect(glossTranslation({ translit: 'al-jidāra', ...{ meaning: 'the wall: here, the walls of Layla’s empty home.' } })).toBe('al-jidāra');
    expect(glossTranslation({ translation: '  ', translit: 'jidāra' })).toBe('jidāra');
  });
  it('is never empty', () => {
    expect(glossTranslation({ translit: '' })).toBe('Meaning');
  });
});

describe('glossTransliteration', () => {
  it('prefers saved transliteration and separates a clearly marked article in the fallback', () => {
    expect(glossTransliteration('الْمَوْتِ', ' al-mawti ')).toBe('al-mawti');
    expect(glossTransliteration('الْمَوْتِ')).toBe('al-mawti');
  });
});
