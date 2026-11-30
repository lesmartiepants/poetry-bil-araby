import { describe, expect, it } from 'vitest';
import { glossTranslation } from './gloss';

describe('glossTranslation', () => {
  it('uses the translation when the gloss has one', () => {
    expect(glossTranslation({ translation: ' the dwellings ', meaning: 'x', translit: 'y' })).toBe('the dwellings');
  });
  it('falls back to the first clause of the meaning for older cached glosses', () => {
    expect(glossTranslation({ meaning: 'the wall: here, the walls of Layla’s empty home.', translit: 'al-jidāra' })).toBe('the wall');
  });
  it('caps the fallback at six words', () => {
    expect(glossTranslation({ meaning: 'one two three four five six seven eight', translit: 't' })).toBe('one two three four five six');
  });
  it('is never empty', () => {
    expect(glossTranslation({ meaning: '', translit: 'jidāra' })).toBe('jidāra');
    expect(glossTranslation({ meaning: '', translit: '' })).toBe('Meaning');
  });
});
