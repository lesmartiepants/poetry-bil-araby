// Fills word starts the aligner could not place, so one unplaced word never leaves a hole in the glow (issue #841).
// Pure: no DOM, no audio. A known cue is never moved; a gap that cannot be filled safely stays null (the line then glows
// whole, or holds the previous word, exactly as before).
//
// Missing cues come from the Gemini fallback (coverage >= 85%) and from Live transcript cues; FastConformer rows are
// complete, so for them this changes nothing.

// Same marks as arabic.ts `stripMarks` (kept inline so this file has no imports and can run under plain node for the eval).
const MARKS = /[ً-ٰٟۖ-ۭـ]/g;
const letters = (word: string) => Math.max(1, [...word.replace(MARKS, '')].length);
const isTime = (t: number | null | undefined): t is number => typeof t === 'number' && Number.isFinite(t);

/**
 * One verse. `starts[i]` is word i's start in seconds or null; `words` are the verse's words (for letter counts);
 * `lineStart` is this verse's start; `lineEnd` is where the next verse starts (or the duration for the last one).
 */
export function fillLine(
  starts: (number | null)[],
  words: string[],
  lineStart: number | null | undefined,
  lineEnd: number | null | undefined,
): (number | null)[] {
  const n = starts.length;
  const out = starts.slice();
  const known: number[] = [];
  starts.forEach((t, i) => { if (isTime(t)) known.push(i); });
  if (!known.length || known.length === n || words.length !== n) return out; // nothing known: line-only glow. Nothing missing: done.
  const weight = words.map(letters);
  // Words from..to-1 share the span [t0, t1) in proportion to their letters; `from` itself starts at t0.
  const spread = (from: number, to: number, t0: number, t1: number, firstIsAnchor: boolean) => {
    if (!(t1 > t0)) return; // garbage or no room: leave null
    let total = 0;
    for (let j = from; j < to; j++) total += weight[j];
    let cum = firstIsAnchor ? weight[from] : 0;
    for (let j = firstIsAnchor ? from + 1 : from; j < to; j++) {
      out[j] = t0 + ((t1 - t0) * cum) / total;
      cum += weight[j];
    }
  };
  const first = known[0];
  if (first > 0 && isTime(lineStart) && lineStart < (starts[first] as number)) spread(0, first, lineStart, starts[first] as number, false);
  for (let a = 0; a + 1 < known.length; a++) {
    if (known[a + 1] - known[a] > 1) spread(known[a], known[a + 1], starts[known[a]] as number, starts[known[a + 1]] as number, true);
  }
  const last = known[known.length - 1];
  if (last < n - 1 && isTime(lineEnd)) {
    const t0 = starts[last] as number;
    if (lineEnd > t0) {
      let total = 0;
      for (let j = last; j < n; j++) total += weight[j];
      let cum = weight[last];
      for (let j = last + 1; j < n; j++) {
        out[j] = t0 + ((lineEnd - t0) * cum) / total;
        cum += weight[j];
      }
    }
  }
  // Safety: a filled word must sit strictly between the neighbouring words it sits between; otherwise it stays null.
  let prev = -Infinity;
  for (let j = 0; j < n; j++) {
    const t = out[j];
    if (!isTime(t)) continue;
    if (!isTime(starts[j]) && !(t > prev)) out[j] = null;
    else prev = t;
  }
  return out;
}

/**
 * Fills the gaps in a recording's word starts. `lines` are the verses' Arabic text; `lineStarts` the verse starts;
 * `duration` the take length (the last verse's end; pass NaN/Infinity when the media is not loaded yet).
 * Returns new arrays (known cues bit-for-bit as given); the input is untouched.
 */
export function fillWordStarts(
  wordStarts: (number | null)[][],
  lines: string[],
  lineStarts: number[],
  duration: number,
): (number | null)[][] {
  return wordStarts.map((row, i) => {
    const words = (lines[i] ?? '').split(/\s+/).filter(Boolean);
    const end = i + 1 < lineStarts.length ? lineStarts[i + 1] : duration;
    return fillLine(row, words, lineStarts[i], Number.isFinite(end) ? end : null);
  });
}

export type FillableLiveCue = { line: number; word: number; start: number; end: number };

/**
 * Live transcript cues skip words the transcript missed. Between two cues of one verse, give each skipped word a start
 * (letter-weighted) and an end at the next word's start. A verse's leading and trailing gaps have no clock to lean on in
 * Live, so they stay as they are.
 */
export function fillLiveCues<T extends FillableLiveCue>(cues: T[], wordsByLine: string[][], fromLine: number): T[] {
  const out: T[] = [];
  for (let i = 0; i < cues.length; i++) {
    const a = cues[i];
    out.push(a);
    const b = cues[i + 1];
    if (!b || b.line !== a.line || b.word - a.word < 2 || !(b.start > a.start)) continue;
    const words = wordsByLine[a.line - fromLine];
    if (!words || b.word >= words.length) continue;
    let total = 0;
    for (let j = a.word; j < b.word; j++) total += letters(words[j]);
    let cum = letters(words[a.word]);
    for (let j = a.word + 1; j < b.word; j++) {
      const start = a.start + ((b.start - a.start) * cum) / total;
      cum += letters(words[j]);
      const end = j + 1 < b.word ? a.start + ((b.start - a.start) * cum) / total : b.start;
      out.push({ ...a, word: j, start, end });
    }
  }
  return out;
}
