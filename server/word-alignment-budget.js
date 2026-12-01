// Which engine can align a take of this length, decided BEFORE any audio is decoded. There is no fixed duration cap:
// the local aligner's memory grows with (frames x CTC states), so we estimate it, compare it with a budget, and if it
// does not fit hand the take to Gemini 3.5 Transcribe; past Gemini's own word-timestamp limit there are no word cues
// (word_alignment stays null and the reader glows line by line).
//
// Env overrides (all optional):
//   ALIGN_MEMORY_BUDGET_MB         default 20    what the take itself may add on top of the model (PCM + CTC trellis + emissions).
//                                                The model session and ONNX windows cost ~420-500 MB peak RSS (measured in Docker at
//                                                512 MB: 424 MB for 200 s, 432 for 360 s, 536 for 597 s), so on the 512 MB Render
//                                                Starter API long takes leave no headroom. 20 MB is the estimate for a ~300 s take
//                                                (18-20 MB at 4.5-8.5 tokens/s), so takes over about 5 minutes go to Gemini.
//                                                On Render Standard (2 GB) set it to 150 and every take up to ~30 min runs locally.
//   ALIGN_LOCAL_TIMEOUT_BASE_MS    default 60000 local timeout = base + per-second x audio seconds ...
//   ALIGN_LOCAL_TIMEOUT_PER_S_MS   default 600   ... (Render 0.5 CPU measured RTF 0.26, so 600 ms/s is ~2x headroom)
//   RECITATION_ALIGNER_LOCAL_TIMEOUT_MS          a fixed timeout, if set, wins over the scaled one (older knob)
//   ALIGN_GEMINI_MAX_SECONDS       default 1800  Gemini 3.5 Transcribe truncates word-timestamp requests beyond 30 minutes
//   ALIGN_GEMINI_MAX_INLINE_MB     default 60    inline base64 requests are capped at 100 MB; base64 adds a third
import process from 'node:process';

const num = (name, fallback) => {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
};

export const memoryBudgetMB = () => num('ALIGN_MEMORY_BUDGET_MB', 20);
export const geminiMaxSeconds = () => num('ALIGN_GEMINI_MAX_SECONDS', 1800);
export const geminiMaxInlineBytes = () => num('ALIGN_GEMINI_MAX_INLINE_MB', 60) * 1e6;

export function localTimeoutMs(seconds) {
  const fixed = Number(process.env.RECITATION_ALIGNER_LOCAL_TIMEOUT_MS);
  if (fixed > 0) return fixed;
  return (
    num('ALIGN_LOCAL_TIMEOUT_BASE_MS', 60_000) + num('ALIGN_LOCAL_TIMEOUT_PER_S_MS', 600) * seconds
  );
}

export const geminiTimeoutMs = (seconds) =>
  Number(process.env.RECITATION_ALIGNER_GEMINI_TIMEOUT_MS) || 60_000 + 50 * seconds;

export const FRAME_SEC = 0.08;

/** MB the take itself adds: 16-bit PCM, 2-bit Viterbi backpointers (frames x states / 4) and the compact emissions. */
export function estimateLocalMemoryMB({ seconds, tokens, columns = 400 }) {
  const frames = Math.ceil(seconds / FRAME_SEC) + 1;
  const states = 2 * tokens + 1;
  const pcm = seconds * 16_000 * 2;
  const back = (frames * states) / 4;
  const emissions = frames * Math.min(columns, tokens + 1) * 4;
  return (pcm + back + emissions) / 1e6;
}

/** Tokens a transcript will need, before the model is loaded: measured 1.15 pieces per letter on the 597 s poem. */
export const estimateTokens = (lines) => {
  const letters = lines.join(' ').replace(/[^ء-يٱ]/gu, '').length;
  return Math.ceil(letters * 1.2);
};

/**
 * Pick the engine for a take: `{ engine: 'local' | 'gemini' | 'none', reason, estimatedMB }`.
 * `bytes` is the size of the delivery file (for Gemini's inline upload limit).
 */
export function planAlignment({
  seconds,
  bytes = 0,
  lines,
  tokens = estimateTokens(lines),
  localReady = true,
}) {
  const estimatedMB = Math.round(estimateLocalMemoryMB({ seconds, tokens }));
  const budget = memoryBudgetMB();
  if (localReady && estimatedMB <= budget)
    return { engine: 'local', reason: 'within budget', estimatedMB };
  const over = localReady
    ? `estimated ${estimatedMB} MB > budget ${budget} MB`
    : 'local model missing';
  if (seconds <= geminiMaxSeconds() && bytes <= geminiMaxInlineBytes())
    return { engine: 'gemini', reason: over, estimatedMB };
  return {
    engine: 'none',
    reason: `${over}; ${seconds > geminiMaxSeconds() ? `${Math.round(seconds)} s > Gemini ${geminiMaxSeconds()} s` : `${Math.round(bytes / 1e6)} MB > Gemini inline ${geminiMaxInlineBytes() / 1e6} MB`}`,
    estimatedMB,
  };
}
