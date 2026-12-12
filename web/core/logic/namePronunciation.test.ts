import { describe, expect, it } from 'vitest';
import { needsNameLookup, resolveArabicName } from './namePronunciation';

describe('Arabic welcome names', () => {
  const pairs = { santiago: 'سانتياغو', yusuf: 'يوسف' };
  const pronunciations = { sean: 'SH AO1 N', niamh: 'N AY1 AH0 M', pine: 'P AY1 N', mace: 'M EY1 S' };

  it('prefers a trusted override and then an existing Arabic spelling', () => {
    expect(resolveArabicName('Niamh', pairs, pronunciations)).toBe('نيف');
    expect(resolveArabicName('Santiago Yusuf', pairs)).toBe('سانتياغو يوسف');
    expect(needsNameLookup('Santiago Yusuf', pairs)).toBe(false);
  });

  it('renders sounds from CMUdict and joins mixed-source names', () => {
    expect(needsNameLookup('Sean', pairs)).toBe(true);
    expect(resolveArabicName('Sean-Pine عمرو', pairs, pronunciations)).toBe('شون-باين عمرو');
    expect(resolveArabicName('Ma\u0301ce', pairs, pronunciations)).toBe('ميس');
  });

  it('preserves Arabic input and leaves unknown or unsupported names without a rendering', () => {
    expect(resolveArabicName('نُور')).toBe('نُور');
    expect(resolveArabicName('Talyn', pairs, pronunciations)).toBe('');
    expect(resolveArabicName('Sean Talyn', pairs, pronunciations)).toBe('');
    expect(resolveArabicName('constructor')).toBe('');
    expect(needsNameLookup('')).toBe(false);
  });
});
