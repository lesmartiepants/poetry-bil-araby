// The cue format every aligner returns and every reader checks, independent of which engine made it.
import { createHash } from 'node:crypto';

export const textHash = (lines) => createHash('sha256').update(JSON.stringify(lines)).digest('hex');

const increasing = (starts, duration) =>
  starts.every(
    (time, i) =>
      Number.isFinite(time) && time >= 0 && time < duration && (!i || time > starts[i - 1])
  );

export function validCues(cues, lines, duration) {
  if (
    !Array.isArray(cues?.lineStarts) ||
    cues.lineStarts.length !== lines.length ||
    cues.lineStarts[0] !== 0 ||
    !increasing(cues.lineStarts, duration) ||
    !Array.isArray(cues.wordStarts) ||
    cues.wordStarts.length !== lines.length
  )
    return false;

  let hasWord = false;
  for (const [i, line] of lines.entries()) {
    const starts = cues.wordStarts[i];
    if (!Array.isArray(starts) || starts.length !== line.trim().split(/\s+/u).length) return false;
    const known = starts.filter((start) => start !== null);
    if (
      !increasing(known, cues.lineStarts[i + 1] ?? duration) ||
      known.some((start) => start < cues.lineStarts[i])
    )
      return false;
    hasWord ||= known.length > 0;
  }
  return hasWord;
}
