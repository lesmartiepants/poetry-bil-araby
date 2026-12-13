import type { TranscriptWordTiming } from './alignTranscriptTimings.js';

export const DEFAULT_LIVE_TIMING_PROFILE: string;

export function applyLiveTimingProfile(options: {
  profile: string;
  alignedTimings: TranscriptWordTiming[];
  fallbackTimings: TranscriptWordTiming[];
  wordOffsets: number[];
  directMatches: boolean[];
}): TranscriptWordTiming[];
