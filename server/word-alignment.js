import { createHash } from 'node:crypto';
import { Buffer } from 'node:buffer';
import process from 'node:process';
import { setTimeout as wait } from 'node:timers/promises';
import { m4aToPcm } from './recitation.js';

const VERSION = 'arabic-ctc-v1';
const MAX_SECONDS = 180;

export const textHash = (lines) => createHash('sha256').update(JSON.stringify(lines)).digest('hex');

const increasing = (starts, duration) =>
  starts.every(
    (time, i) =>
      Number.isFinite(time) && time >= 0 && time < duration && (!i || time > starts[i - 1])
  );

function validCues(cues, lines, duration) {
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

/** Consume the exact delivery file. Batch, backfill and on-demand share this contract. */
export async function alignRecitation({ audio, lines, duration }) {
  const endpoint = process.env.RECITATION_ALIGNER_URL;
  const token = process.env.RECITATION_ALIGNER_TOKEN;
  if (!endpoint || !token || process.env.TTS_FAKE === '1' || duration > MAX_SECONDS) return null;
  const pcm = await m4aToPcm(audio, MAX_SECONDS + 1);
  if (pcm.length > 24_000 * 2 * MAX_SECONDS) return null;
  const url = new URL('/align', endpoint);
  const signal = AbortSignal.timeout(Number(process.env.RECITATION_ALIGNER_TIMEOUT_MS) || 30_000);
  const request = {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ lines, pcm: Buffer.from(pcm).toString('base64'), version: VERSION }),
    signal,
  };
  let response = await fetch(url, request);
  // A voice change can start a second take while the one-slot worker is still aligning the first.
  // Keep the same deadline for waiting and inference so a busy worker cannot extend the fallback.
  for (let delayMs = 1_000; response.status === 503; delayMs = Math.min(delayMs * 2, 5_000)) {
    await response.body?.cancel();
    await wait(delayMs, undefined, { signal });
    response = await fetch(url, request);
  }
  if (!response.ok) throw new Error(`Word aligner HTTP ${response.status}`);
  const cues = await response.json();
  // Allow the final cue in encoder padding when it still lies on the actual media clock.
  if (cues.version !== VERSION || !validCues(cues, lines, pcm.length / 48_000)) return null;
  return {
    version: VERSION,
    textHash: textHash(lines),
    lineStarts: cues.lineStarts,
    wordStarts: cues.wordStarts,
  };
}

export function matchingAlignment(alignment, lines, duration) {
  return alignment?.version === VERSION &&
    alignment.textHash === textHash(lines) &&
    validCues(alignment, lines, duration + 0.05)
    ? alignment
    : null;
}
