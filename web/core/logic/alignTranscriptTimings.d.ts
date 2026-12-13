export interface TranscriptWordTiming {
  word: string;
  start: number;
  end: number;
}

export function alignTranscriptTimings(
  words: string[],
  transcript: TranscriptWordTiming[],
): { timings: TranscriptWordTiming[]; matchedCount: number; directMatches?: boolean[] } | null;
