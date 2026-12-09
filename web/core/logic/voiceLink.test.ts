import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_PREFS } from './prefs';
import { applyVoiceChoice, linkVoice, parseVoiceParams, withVoiceParams } from './voiceLink';

afterEach(() => linkVoice.set({}));

describe('voice in the poem link', () => {
  it('reads a known voice and source, ignoring case', () => {
    expect(parseVoiceParams('?voice=sulafat&source=REST')).toEqual({ voice: 'Sulafat', recitationSource: 'rest' });
  });

  it('ignores unknown voices, unknown sources and other parameters', () => {
    expect(parseVoiceParams('?voice=Charon&source=radio&utm=x')).toEqual({});
    expect(parseVoiceParams('')).toEqual({});
    expect(parseVoiceParams('?source=live')).toEqual({ recitationSource: 'live' });
  });

  it('writes voice and source, keeping other parameters and the hash', () => {
    const url = withVoiceParams('https://bilaraby.app/p/qifa?utm=x#l3', 'Orus', 'auto');
    const u = new URL(url);
    expect(u.pathname).toBe('/p/qifa');
    expect(u.searchParams.get('utm')).toBe('x');
    expect(u.searchParams.get('voice')).toBe('Orus');
    expect(u.searchParams.get('source')).toBe('auto');
    expect(u.hash).toBe('#l3');
    // round trip
    expect(parseVoiceParams(u.search)).toEqual({ voice: 'Orus', recitationSource: 'auto' });
  });

  it('replaces an older voice in the link instead of adding a second one', () => {
    const url = withVoiceParams('https://bilaraby.app/p/qifa?voice=Orus&source=live', 'Sulafat', 'auto');
    expect(url).toBe('https://bilaraby.app/p/qifa?voice=Sulafat&source=auto');
  });

  it('puts the link choice over saved settings without touching the rest', () => {
    const mine = { ...DEFAULT_PREFS, voice: 'Orus', recitationSource: 'live' as const, font: 'naskh' as const };
    const out = applyVoiceChoice(mine, { voice: 'Sulafat' });
    expect(out.voice).toBe('Sulafat');
    expect(out.recitationSource).toBe('live');
    expect(out.font).toBe('naskh');
    expect(applyVoiceChoice(mine, {})).toBe(mine);
  });

  it('drops only the part the listener picks themselves, and tells subscribers', () => {
    const seen = vi.fn();
    const stop = linkVoice.subscribe(seen);
    linkVoice.set({ voice: 'Sulafat', recitationSource: 'rest' });
    linkVoice.drop({ voice: 'Orus' });
    expect(linkVoice.get()).toEqual({ recitationSource: 'rest' });
    linkVoice.drop({ font: 'naskh' } as never);
    expect(seen).toHaveBeenCalledTimes(2); // set + first drop; an unrelated change is not a change
    stop();
  });
});
