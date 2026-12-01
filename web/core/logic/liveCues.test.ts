import { expect, test } from 'vitest';
import { liveCuePosition, prepareLiveCues } from './liveCues';

test('Live uses matching transcript words as they arrive and falls back to verse timing elsewhere', () => {
  const cues = prepareLiveCues(['سَلَامٌ عَلَيْكُمْ', 'صَبْرٌ جَمِيلٌ'], 4);
  expect(liveCuePosition(cues.read(), 0.5, 4)).toEqual({ line: 4, word: -1 });

  const first = { word: 'سلام', start: 0, end: 0.6 };
  cues.update([first]);
  expect(liveCuePosition(cues.read(), 0.5, 4)).toEqual({ line: 4, word: 0 });
  expect(liveCuePosition(cues.read(), 0.9, 4)).toEqual({ line: 4, word: 0 });

  cues.update([first, { word: 'عليكم', start: 0.6, end: 1.5 }]);
  expect(liveCuePosition(cues.read(), 1.3, 5)).toEqual({ line: 4, word: 1 });
  expect(liveCuePosition(cues.read(), 2, 5)).toEqual({ line: 5, word: -1 });
});

test('Live ignores transcript timings when the words do not match the poem', () => {
  const cues = prepareLiveCues(['صَبْرٌ جَمِيلٌ'], 1);
  cues.update([
    { word: 'عذرا', start: 0, end: 0.5 },
    { word: 'لا', start: 0.5, end: 0.7 },
    { word: 'استطيع', start: 0.7, end: 1.2 },
  ]);
  expect(cues.read()).toEqual([]);
  expect(liveCuePosition(cues.read(), 1, 1)).toEqual({ line: 1, word: -1 });
});
