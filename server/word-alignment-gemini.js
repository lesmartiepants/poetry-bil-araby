// Fallback word alignment: Gemini 3.5 Transcribe word timestamps (one call per recording, no model to host).
//
// Used when the local FastConformer aligner (server/word-alignment-local.js) is missing, fails, times out, or returns cues
// that fail validCues / the coverage floor. Also selectable alone with RECITATION_ALIGNER=gemini.
//
// Bake-off numbers (31 recordings, 1,529 words, against the worker's stored cues; REPORT.md): median 52 ms, p90 113 ms,
// 84% within 100 ms, 97% within 200 ms, 98.8% of words mapped, about 2.6 s per call whatever the length, about
// $0.005 per audio minute. Weak points, handled here: times are rounded to 100 ms (ties are nudged apart), it lands about
// 50 ms early (+50 ms), and it now and then merges or drops a word (a normalised word-sequence DP maps its words onto
// ours; below 85% coverage the result is rejected).
//
// Stored under its own version, 'gemini-transcribe-v1', so a later sweep can upgrade these rows to FastConformer.
import { Buffer } from 'node:buffer';
import process from 'node:process';
import { textHash, validCues } from './word-alignment-cues.js';
import {
  geminiMaxInlineBytes,
  geminiMaxSeconds,
  geminiTimeoutMs,
} from './word-alignment-budget.js';

export const GEMINI_VERSION = 'gemini-transcribe-v1';
const MODEL = 'models/gemini-3.5-transcribe';
const URL_ = 'https://generativelanguage.googleapis.com/v1beta/interactions';
const EARLY_S = 0.05; // Gemini's starts land about 50 ms early
const MIN_COVERAGE = 0.85;

const FOLD = { أ: 'ا', إ: 'ا', آ: 'ا', ٱ: 'ا', ى: 'ي', ة: 'ه', ؤ: 'و', ئ: 'ي', ء: '' };
/** Letters only: no tashkeel, tatweel, punctuation or Latin; alef, ya, ta marbuta and hamza folded. */
export const normalise = (word) =>
  [...word.normalize('NFKD')]
    .filter((c) => (c >= 'ء' && c <= 'ي') || c === 'ٱ')
    .map((c) => FOLD[c] ?? c)
    .join('');

function distance(a, b) {
  if (!a.length && !b.length) return 0;
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diag = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const up = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, diag + (a[i - 1] !== b[j - 1] ? 1 : 0));
      diag = up;
    }
  }
  return row[b.length] / Math.max(a.length, b.length);
}

/** The `word_info` annotations of an Interactions response, as { text, start }. */
export function wordCues(body) {
  const out = [];
  for (const step of body?.steps ?? [])
    for (const content of step.content ?? [])
      for (const note of content.annotations ?? [])
        if (note.type === 'word_info' && Number.isFinite(parseFloat(note.start_offset)))
          out.push({ text: note.text ?? '', start: parseFloat(note.start_offset) });
  return out;
}

/** Map Gemini's words onto ours: edit-distance DP over normalised words (substitution costs 2x the letter distance, insert/delete 1). */
export function mapWords(known, cues, accept = 0.5) {
  const K = known.map(normalise);
  const C = cues.map((c) => normalise(c.text));
  const n = K.length;
  const m = C.length;
  const sub = (i, j) => distance(K[i], C[j]) * 2;
  const D = Array.from({ length: n + 1 }, (_, i) =>
    Float64Array.from({ length: m + 1 }, (_, j) => (i ? (j ? 0 : i) : j))
  );
  for (let i = 1; i <= n; i++)
    for (let j = 1; j <= m; j++)
      D[i][j] = Math.min(D[i - 1][j] + 1, D[i][j - 1] + 1, D[i - 1][j - 1] + sub(i - 1, j - 1));
  const out = new Array(n).fill(null);
  let i = n;
  let j = m;
  while (i > 0 && j > 0) {
    const c = sub(i - 1, j - 1);
    if (Math.abs(D[i][j] - (D[i - 1][j - 1] + c)) < 1e-9) {
      if (c / 2 <= accept) out[i - 1] = cues[j - 1].start;
      i--;
      j--;
    } else if (Math.abs(D[i][j] - (D[i - 1][j] + 1)) < 1e-9) i--;
    else j--;
  }
  return out;
}

/** Cues for the exact delivery file, or null (no key, over budget, API error is thrown, coverage under 85%, invalid). */
export async function alignGemini({ audio, lines, duration, canCall = () => true, log }) {
  const key = process.env.GEMINI_API_KEY;
  if (!key || process.env.TTS_FAKE === '1' || duration > geminiMaxSeconds()) return null;
  // Word timestamps are limited to 30 minutes (longer audio is silently truncated); inline requests to 100 MB of base64.
  if (audio.length > geminiMaxInlineBytes()) return null;
  if (!canCall()) return null; // the shared daily budget is spent
  const res = await fetch(URL_, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({
      model: MODEL,
      input: [
        { type: 'audio', data: Buffer.from(audio).toString('base64'), mime_type: 'audio/m4a' },
      ],
      generation_config: {
        transcription_config: { mode: { type: 'verbatim', timestamp_granularities: ['word'] } },
      },
    }),
    signal: AbortSignal.timeout(geminiTimeoutMs(duration)),
  });
  if (!res.ok) throw new Error(`Gemini transcribe HTTP ${res.status}`);
  return cuesFromResponse(await res.json(), lines, duration, log);
}

const letters = (text) => text.replace(/[^ء-يٱ]/gu, '').length || 1;

/**
 * A verse Gemini heard none of (it skipped it, or the take did) has no first word, so no start. Place it between the last
 * known word before it and the next known verse start, splitting that gap by letters (the last known word counts too, so
 * the verse never starts before that word has been said). Its words stay null: the reader glows the verse.
 */
export function fillLineStarts(lineStarts, wordStarts, lines, duration) {
  const out = [...lineStarts];
  for (let i = 1; i < out.length; i++) {
    if (out[i] !== null) continue;
    let end = i;
    while (end < out.length && out[end] === null) end++;
    const before = wordStarts
      .slice(0, i)
      .flat()
      .filter((t) => t !== null);
    const lo = before.length ? before.at(-1) : out[i - 1];
    const hi = end < out.length ? out[end] : duration;
    const lastWord = lines[i - 1].trim().split(/\s+/u).at(-1);
    const weights = [letters(lastWord), ...lines.slice(i, end).map(letters)];
    const total = weights.reduce((a, b) => a + b, 0);
    let acc = weights[0];
    for (let j = i; j < end; j++, acc += weights[j - i])
      out[j] = Math.round((lo + ((hi - lo) * acc) / total) * 1000) / 1000;
    i = end;
  }
  return out;
}

export function cuesFromResponse(body, lines, duration, log) {
  const words = lines.map((line) => line.trim().split(/\s+/u));
  const mapped = mapWords(words.flat(), wordCues(body));
  const coverage = mapped.filter((t) => t !== null).length / mapped.length;
  if (coverage < MIN_COVERAGE) {
    log?.error?.(
      'Align',
      `Gemini cues rejected: ${(coverage * 100).toFixed(1)}% of words matched (< ${MIN_COVERAGE * 100}%)`
    );
    return null;
  }
  // +50 ms, then strictly increasing (Gemini rounds to 100 ms, so neighbours tie), and nothing past the end of the take.
  let last = -Infinity;
  const starts = mapped.map((t) => {
    if (t === null) return null;
    const at = Math.round(Math.max(t + EARLY_S, last + 0.001) * 1000) / 1000;
    if (at >= duration) return null;
    last = at;
    return at;
  });
  const wordStarts = [];
  let k = 0;
  for (const line of words) wordStarts.push(starts.slice(k, (k += line.length)));
  const lineStarts = fillLineStarts(
    wordStarts.map((line, i) => (i === 0 ? 0 : (line.find((x) => x !== null) ?? null))),
    wordStarts,
    lines,
    duration
  );
  const cues = { version: GEMINI_VERSION, textHash: textHash(lines), lineStarts, wordStarts };
  if (validCues(cues, lines, duration + 0.05)) return cues;
  log?.error?.('Align', 'Gemini cues rejected: they fail validCues');
  return null;
}
