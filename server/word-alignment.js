import { Buffer } from 'node:buffer';
import process from 'node:process';
import { setTimeout as wait } from 'node:timers/promises';
import { m4aToPcm } from './recitation.js';
import { textHash, validCues } from './word-alignment-cues.js';
import {
  alignLocal,
  LOCAL_VERSION,
  localModelPresent,
  OverBudgetError,
} from './word-alignment-local.js';
import { localTimeoutMs, planAlignment } from './word-alignment-budget.js';
import { alignGemini, GEMINI_VERSION } from './word-alignment-gemini.js';

export { textHash, validCues };

const VERSION = 'arabic-ctc-v1'; // the Render worker (wav2vec2)
const MAX_SECONDS = 180; // the Render worker's own limit; local and Gemini have no fixed cap (word-alignment-budget.js)

/**
 * Which engine aligns: RECITATION_ALIGNER=local|gemini|worker|off.
 *   local  : FastConformer in-process, with the Gemini fallback when it is missing, fails, times out or returns bad cues.
 *   gemini : Gemini 3.5 Transcribe only.   worker: the Render wav2vec2 worker (rollback).   off: no alignment.
 * Unset: local when the model files exist, else worker when RECITATION_ALIGNER_URL is set, else off. TTS_FAKE=1 is always off.
 */
export function alignerMode() {
  if (process.env.TTS_FAKE === '1') return 'off';
  const asked = (process.env.RECITATION_ALIGNER ?? '').toLowerCase();
  if (['off', 'worker', 'gemini', 'local'].includes(asked)) return asked;
  if (localModelPresent()) return 'local';
  return process.env.RECITATION_ALIGNER_URL ? 'worker' : 'off';
}

/**
 * What the sweeper aims for: `{ version }` re-aligns rows with no cues or another version; `{ version: null }` only rows
 * with none (local without its model falls back to Gemini, which must not be swept again and again); null = do not sweep.
 */
export function sweepTarget() {
  const mode = alignerMode();
  if (mode === 'local') return { version: localModelPresent() ? LOCAL_VERSION : null };
  if (mode === 'gemini') return { version: GEMINI_VERSION };
  return null;
}

// Cues from either engine keep serving, so switching modes (or rolling back) never blanks a stored poem.
const SERVED_VERSIONS = new Set([VERSION, LOCAL_VERSION, GEMINI_VERSION]);

/** Consume the exact delivery file. Batch, backfill and on-demand share this contract. */
export async function alignRecitation(job) {
  const mode = alignerMode();
  if (mode === 'worker') return alignWithWorker(job);
  if (mode === 'gemini') return alignGemini(job);
  if (mode !== 'local') return null;
  // No fixed duration cap: estimate local memory from (frames x CTC states); over budget goes to Gemini; past Gemini's own
  // limit there are no word cues (the reader glows line by line). Thresholds: server/word-alignment-budget.js.
  const plan = planAlignment({
    seconds: job.duration,
    bytes: job.audio?.length ?? 0,
    lines: job.lines,
    localReady: localModelPresent(),
  });
  job.log?.info?.(
    'Align',
    `${Math.round(job.duration)} s take: ${plan.engine} (${plan.reason}, local estimate ${plan.estimatedMB} MB)`
  );
  if (plan.engine === 'none') return null;
  if (plan.engine === 'local') {
    try {
      const cues = await withTimeout(alignLocal(job), localTimeoutMs(job.duration));
      if (cues && coverage(cues) >= 0.85) return cues;
    } catch (error) {
      const why = error instanceof OverBudgetError ? 'over budget' : error.message;
      job.log?.error?.('Align', `local aligner: ${why}; trying Gemini`);
    }
  }
  return alignGemini(job);
}

const coverage = (cues) => {
  const all = cues.wordStarts.flat();
  return all.filter((t) => t !== null).length / all.length;
};
const withTimeout = (promise, ms) =>
  Promise.race([
    promise,
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error(`timed out after ${ms} ms`)), ms).unref()
    ),
  ]);

async function alignWithWorker({ audio, lines, duration }) {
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
  return SERVED_VERSIONS.has(alignment?.version) &&
    alignment.textHash === textHash(lines) &&
    validCues(alignment, lines, duration + 0.05)
    ? alignment
    : null;
}
