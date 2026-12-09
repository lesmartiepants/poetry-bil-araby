import { describe, expect, test } from 'vitest';
import { fillLine, fillLiveCues, fillWordStarts } from './cueFill';

// Words of 2, 4, 2, 4 letters, so weights are easy to read.
const four = ['اب', 'ابجد', 'اب', 'ابجد'];

describe('fillLine', () => {
  test('a single null mid-line is placed between its neighbours, by letters', () => {
    // anchor 0 (2 letters) at 1.0, next known at 4.0 (word 2): word 1 starts after word 0's share: 1 + 3 * 2/6 = 2.0
    const out = fillLine([1, null, 4, 5], four, 0.5, 6);
    expect(out).toEqual([1, 2, 4, 5]);
  });

  test('consecutive nulls share the gap in proportion to their letters', () => {
    const out = fillLine([0, null, null, 6], ['ab', 'abcd', 'ab', 'x'], 0, 8);
    // span 0..6 over words 0,1,2 with weights 2,4,2 (total 8): word 1 at 6*2/8, word 2 at 6*6/8
    expect(out).toEqual([0, 1.5, 4.5, 6]);
  });

  test('marks do not count as letters', () => {
    // 'بَ' is one letter, 'ابجد' four: the gap [0,5) splits 1:4 after the anchor
    expect(fillLine([0, null, 5], ['بَّ', 'ابجد', 'x'], 0, 9)[1]).toBe(1);
  });

  test('a leading null starts at the line start', () => {
    expect(fillLine([null, 3, 4], ['ab', 'ab', 'ab'], 1, 6)).toEqual([1, 3, 4]);
    // two leading nulls: split [1, 3) by letters 2:2
    expect(fillLine([null, null, 3], ['ab', 'ab', 'ab'], 1, 6)).toEqual([1, 2, 3]);
  });

  test('a trailing null on the last line runs to the duration', () => {
    // last known at 4 (2 letters), trailing word 2 letters: 4 + (10-4) * 2/4 = 7
    expect(fillLine([1, 4, null], ['ab', 'ab', 'ab'], 0, 10)).toEqual([1, 4, 7]);
  });

  test('a trailing null on an inner line runs to the next line start', () => {
    expect(fillLine([1, 2, null], ['ab', 'ab', 'ab'], 0, 3)).toEqual([1, 2, 2.5]);
  });

  test('a whole line of nulls stays null (line-only glow)', () => {
    expect(fillLine([null, null, null], ['a', 'b', 'c'], 2, 5)).toEqual([null, null, null]);
  });

  test('a line with one word: nothing to fill either way', () => {
    expect(fillLine([null], ['ab'], 0, 3)).toEqual([null]);
    expect(fillLine([1.5], ['ab'], 0, 3)).toEqual([1.5]);
  });

  test('the empty verse and the empty array are returned as they are', () => {
    expect(fillLine([], [], 0, 1)).toEqual([]);
    expect(fillWordStarts([], [], [], 10)).toEqual([]);
  });

  test('garbage in: equal or non-monotonic known cues are never moved and gaps beside them stay null', () => {
    expect(fillLine([2, null, 2], ['ab', 'ab', 'ab'], 0, 5)).toEqual([2, null, 2]);
    expect(fillLine([5, null, 3], ['ab', 'ab', 'ab'], 0, 6)).toEqual([5, null, 3]);
    const messy = [3, 1, null, 2, 9];
    const out = fillLine(messy, ['ab', 'ab', 'ab', 'ab', 'ab'], 0, 10);
    expect(out[0]).toBe(3);
    expect(out[1]).toBe(1);
    expect(out[3]).toBe(2);
    expect(out[4]).toBe(9);
    expect(out[2]).toBe(1.5); // between the cues 1 and 2 it can still be placed, above its predecessor
  });

  test('a line start later than the first known word leaves the leading gap null', () => {
    expect(fillLine([null, 2, 3], ['ab', 'ab', 'ab'], 5, 6)).toEqual([null, 2, 3]);
    expect(fillLine([null, 2, 3], ['ab', 'ab', 'ab'], 2, 6)).toEqual([null, 2, 3]);
  });

  test('a missing line start or end only skips the leading/trailing gap', () => {
    expect(fillLine([null, 2, null, 4, null], ['ab', 'ab', 'ab', 'ab', 'ab'], null, null)).toEqual([null, 2, 3, 4, null]);
  });

  test('a word count that does not match the cues is left alone', () => {
    expect(fillLine([1, null, 3], ['ab', 'ab'], 0, 5)).toEqual([1, null, 3]);
  });

  test('never changes a known cue and always returns strictly increasing starts for clean input', () => {
    for (let seed = 1; seed <= 200; seed++) {
      let x = seed;
      const rnd = () => (x = (x * 48271) % 2147483647) / 2147483647;
      const n = 2 + Math.floor(rnd() * 10);
      const words = Array.from({ length: n }, () => 'ا'.repeat(1 + Math.floor(rnd() * 6)));
      const truth = Array.from({ length: n }, (_, i) => 1 + i * 0.5 + rnd() * 0.3);
      const cues = truth.map((t) => (rnd() < 0.35 ? null : t));
      const out = fillLine(cues, words, 0.5, truth[n - 1] + 1);
      cues.forEach((t, i) => { if (t !== null) expect(Object.is(out[i], t)).toBe(true); });
      const placed = out.filter((t): t is number => t !== null);
      placed.forEach((t, i) => { if (i) expect(t).toBeGreaterThan(placed[i - 1]); });
      if (cues.some((t) => t !== null)) expect(placed.length).toBeGreaterThanOrEqual(cues.filter((t) => t !== null).length);
    }
  });
});

describe('fillWordStarts', () => {
  test('works verse by verse, with the next verse start (or the duration) as the end', () => {
    const lines = ['اب اب اب', 'اب اب'];
    const input = [[0.5, 1, null], [3, null]];
    const out = fillWordStarts(input, lines, [0, 3], 8);
    expect(out).toEqual([[0.5, 1, 2], [3, 5.5]]);
    expect(input).toEqual([[0.5, 1, null], [3, null]]); // the input is not mutated
  });

  test('an unloaded duration (NaN) skips the last verse trailing gap only', () => {
    expect(fillWordStarts([[1, null]], ['اب اب'], [0], NaN)).toEqual([[1, null]]);
  });

  test('a verse with no known words stays null', () => {
    expect(fillWordStarts([[null, null], [3, 4]], ['اب اب', 'اب اب'], [0, 3], 8)).toEqual([[null, null], [3, 4]]);
  });
});

describe('fillLiveCues', () => {
  const cue = (line: number, word: number, start: number, end: number) => ({ line, word, start, end });
  const lines = [['اب', 'ابجد', 'اب', 'ابجد'], ['اب', 'اب']];

  test('skipped words get a letter-weighted start and an end at the next word', () => {
    const out = fillLiveCues([cue(4, 0, 0, 0.9), cue(4, 3, 3, 4)], lines, 4);
    expect(out.map((c) => [c.word, c.start])).toEqual([[0, 0], [1, 0.75], [2, 2.25], [3, 3]]);
    expect(out[1].end).toBe(out[2].start);
    expect(out[2].end).toBe(3);
  });

  test('known cues come through untouched and in order, including across verses', () => {
    const input = [cue(4, 0, 0, 1), cue(4, 1, 1, 2), cue(5, 1, 5, 6)];
    expect(fillLiveCues(input, lines, 4)).toEqual(input);
  });

  test('leading and trailing gaps in a verse stay as they are', () => {
    const input = [cue(4, 1, 1, 2), cue(4, 2, 2, 3)];
    expect(fillLiveCues(input, lines, 4)).toEqual(input);
  });

  test('cues that do not increase, or point outside the verse, are not bridged', () => {
    expect(fillLiveCues([cue(4, 0, 2, 3), cue(4, 3, 2, 3)], lines, 4)).toHaveLength(2);
    expect(fillLiveCues([cue(4, 0, 0, 1), cue(4, 9, 3, 4)], lines, 4)).toHaveLength(2);
    expect(fillLiveCues([], lines, 4)).toEqual([]);
  });
});
