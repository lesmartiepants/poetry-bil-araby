// Gates run on every take: STT (no English, no extra text, no missing lines), plausible length,
// no refusal, no cut-off. The end burst is a diagnostic only (see audio.mjs), never a gate.
import fs from 'node:fs';
import { API, STT_MODEL, LEN_MIN, LEN_MAX, SECONDS_PER_LETTER_DIV } from './config.mjs';
import { post } from './http.mjs';
import { arabicLetters } from './poems.mjs';

// Same normalisation as tts-reproduce.mjs
export const norm = (t) =>
  t
    .replace(/[ً-ٰٟـ]/g, '')
    .replace(/[إأآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[^ء-ي\sA-Za-z]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

const STT_PROMPT =
  'Transcribe this audio verbatim, in the language(s) actually spoken, with no translation, no commentary and no timestamps. If any part is English, write that English too. Output only the transcript.';

export async function sttCheck(wavPath, lines, run) {
  const data64 = fs.readFileSync(wavPath).toString('base64');
  const { status, json } = await post(
    `${API}/models/${STT_MODEL}:generateContent`,
    {
      contents: [{ parts: [{ inlineData: { mimeType: 'audio/wav', data: data64 } }, { text: STT_PROMPT }] }],
      generationConfig: { temperature: 0 },
    },
    STT_MODEL,
    run
  );
  const text = json?.candidates?.[0]?.content?.parts?.map((x) => x.text).join('') || '';
  if (status !== 200 || !text) return { ok: false, error: `stt status ${status}`, text: '' };
  const poemWords = norm(lines.join(' '));
  const words = norm(text);
  const set = new Set(poemWords);
  const tset = new Set(words);
  const extra = words.filter((w) => !set.has(w)).length / (words.length || 1);
  const coverage = poemWords.filter((w) => tset.has(w)).length / (poemWords.length || 1);
  const latin = (text.match(/[A-Za-z]{3,}/g) || []).length;
  const lineCov = lines.map((l) => {
    const w = norm(l);
    return w.length ? w.filter((x) => tset.has(x)).length / w.length : 1;
  });
  const missingLines = lineCov.map((c, i) => (c < 0.5 ? i + 1 : 0)).filter(Boolean);
  const flags = [];
  if (latin) flags.push(`English/Latin text (${latin} words)`);
  if (words.length > poemWords.length * 1.4) flags.push(`extra speech: ${words.length} words vs poem ${poemWords.length}`);
  if (extra > 0.4) flags.push(`${Math.round(extra * 100)}% of words not in poem`);
  if (coverage < 0.6) flags.push(`only ${Math.round(coverage * 100)}% of poem words found`);
  if (missingLines.length) flags.push(`missing lines: ${missingLines.join(',')}`);
  return {
    ok: true,
    text,
    coverage: +coverage.toFixed(2),
    extra: +extra.toFixed(2),
    latin,
    missingLines,
    lastLineCoverage: +lineCov[lineCov.length - 1].toFixed(2),
    flags,
  };
}

export function lengthGate(durationS, lines) {
  const expectedS = +(arabicLetters(lines) / SECONDS_PER_LETTER_DIV).toFixed(1);
  const ratio = +(durationS / expectedS).toFixed(2);
  return { expectedS, ratio, pass: ratio >= LEN_MIN && ratio <= LEN_MAX };
}

/**
 * Combine everything into pass/fail. `gen` = { finishReason, blockReason, hasAudio, text, liveReason }.
 * Cut-off: finishReason not STOP (A), live reason not complete/idle (B, idle is the expected end), or
 * the last poem line missing from the transcript.
 */
export function evaluate({ track, gen, durationS, lines, stt }) {
  const refusal =
    !gen.hasAudio ||
    !!gen.blockReason ||
    /SAFETY|PROHIBITED|BLOCKLIST|RECITATION|SPII|IMAGE_SAFETY/i.test(gen.finishReason || '') ||
    (gen.text && !gen.hasAudio);
  const cutoffReasons = [];
  if (track === 'A' && gen.finishReason && gen.finishReason !== 'STOP') cutoffReasons.push(`finishReason ${gen.finishReason}`);
  if (track === 'B' && gen.liveReason && !['complete', 'idle'].includes(gen.liveReason)) cutoffReasons.push(`live ended: ${gen.liveReason}`);
  if (stt?.ok && stt.lastLineCoverage < 0.5) cutoffReasons.push('last line not in transcript');
  const len = durationS ? lengthGate(durationS, lines) : { pass: false, ratio: null, expectedS: null };
  const gates = {
    stt: stt?.ok ? { pass: stt.flags.length === 0, flags: stt.flags } : { pass: false, flags: [stt?.error || 'STT not run'] },
    length: len,
    refusal: { pass: !refusal },
    cutoff: { pass: cutoffReasons.length === 0, reasons: cutoffReasons },
  };
  const pass = gates.stt.pass && gates.length.pass && gates.refusal.pass && gates.cutoff.pass;
  return { gates, pass };
}
