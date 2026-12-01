import { describe, expect, it } from 'vitest';
import { wordState } from './readAlong';

describe('wordState', () => {
  it('glows the current word and greys the earlier ones when there are word timings', () => {
    expect([0, 1, 2].map((w) => wordState(w, 1, true, false))).toEqual(['past', 'now', 'future']);
  });
  it('glows every word of the active line when no word is current and the recording is line-only', () => {
    expect([0, 1, 2].map((w) => wordState(w, -1, true, true))).toEqual(['now', 'now', 'now']);
  });
  it('does not flash the whole line before the first word when word timings exist', () => {
    expect([0, 1, 2].map((w) => wordState(w, -1, true, false))).toEqual(['plain', 'plain', 'plain']);
  });
  it('greys read lines and leaves unread lines plain', () => {
    expect(wordState(0, Infinity, false, true)).toBe('past');
    expect(wordState(0, -2, false, true)).toBe('plain');
  });
  it('is plain when not listening', () => {
    expect(wordState(0, undefined, false, true)).toBe('plain');
  });
});
