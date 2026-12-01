import { words } from './arabic';
import { fillLiveCues } from './cueFill';
import { alignTranscriptTimings, type TranscriptWordTiming } from '../../../src/utils/alignTranscriptTimings.js';
import { applyLiveTimingProfile, DEFAULT_LIVE_TIMING_PROFILE } from '../../../src/utils/liveTimingProfiles.js';

export type LiveCue = { line: number; word: number; start: number; end: number };
// Match the old reader's offset for transcript estimates that lead the speech.
const HIGHLIGHT_LAG = 0.25;

function alignLiveCues(lines: string[][], transcript: TranscriptWordTiming[], fromLine: number): LiveCue[] {
  const text = lines.flat();
  const match = alignTranscriptTimings(text, transcript);
  if (!match?.directMatches || match.matchedCount / transcript.length < 0.5) return [];
  const direct = match.directMatches;
  const offsets: number[] = [];
  let offset = 0;
  for (const line of lines) {
    offsets.push(offset);
    offset += line.length;
  }
  const timings = applyLiveTimingProfile({
    profile: DEFAULT_LIVE_TIMING_PROFILE,
    alignedTimings: match.timings,
    fallbackTimings: match.timings,
    directMatches: direct,
    wordOffsets: offsets,
  });
  return lines.flatMap((line, index) => {
    const start = offsets[index];
    const complete = direct[start] && direct[start + line.length - 1];
    return line.flatMap((_, word) => {
      const i = start + word;
      const timing = timings[i];
      if ((!complete && !direct[i]) || timing.end <= timing.start) return [];
      return [{ line: fromLine + index, word, start: timing.start, end: timing.end }];
    });
  });
}

export function liveCuePosition(cues: LiveCue[], elapsed: number, estimatedLine: number) {
  const time = Math.max(0, elapsed - HIGHLIGHT_LAG);
  let next = cues.length;
  while (next > 0 && cues[next - 1].start > time) next--;
  const previous = cues[next - 1];
  if (previous && time < previous.end) return { line: previous.line, word: previous.word };
  const line = Math.max(previous?.line ?? 0, Math.min(estimatedLine, cues[next]?.line ?? estimatedLine));
  return { line, word: previous?.line === line ? previous.word : -1 };
}

export function prepareLiveCues(lines: string[], fromLine: number) {
  const verseWords = lines.map(words);
  let updated: TranscriptWordTiming[] | undefined;
  let cues: LiveCue[] = [];
  return {
    update(timings: TranscriptWordTiming[]) { updated = timings; },
    read() {
      if (updated) {
        cues = fillLiveCues(alignLiveCues(verseWords, updated, fromLine), verseWords, fromLine);
        updated = undefined;
      }
      return cues;
    },
  };
}
