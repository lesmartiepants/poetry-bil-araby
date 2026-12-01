// In-process word alignment: FastConformer-Quran int8 (CTC) on onnxruntime-node, inside the API process.
//
// LICENCE CONDITION. The model is NPL-1.1 (Quran-Lab No-Profit License). It may be used in a free, non-profit app,
// including hosting at cost. It may NOT be used where anything in the app makes a profit: paid features, subscriptions,
// ads. If the app ever earns money, REMOVE THIS MODEL (delete .cache/aligner, set RECITATION_ALIGNER=worker|off) and
// use one of the alternatives below. Its LICENSE file is kept next to the model files (scripts/fetch-aligner-model.mjs).
// Derivatives stay NPL-1.1.
//
// ALTERNATIVES (bake-off 2026-11-30, voice-optimization/alignment-bakeoff/REPORT.md; 31 recitations, 1,529 words,
// error measured against the cues the current worker stored, which are not ground truth):
//   - Today's wav2vec2 worker (jonatasgrosman XLSR-53 Arabic CTC, torch fp32, `arabic-ctc-v1`): the reference itself,
//     20 ms grid, but 90-110 s for a 60 s take on Render 0.5 CPU and a separate Standard service (~$25/mo).
//   - parseh/aligner-ar int8 (Apache-2.0, ONNX): the same wav2vec2 model, so 0 ms median vs the reference, 98.6% within
//     200 ms. 356 MB of weights, 0.9-1.25 GB peak, RTF 0.23 on this Mac: needs a bigger plan, no speed win.
//   - MMS-300m aligner (CC-BY-NC-4.0): 1 ms median, 96.5% within 200 ms, RTF 0.073, but torch only (2.7 GB peak), no ONNX.
//   - Gemini 3.5 Transcribe word timestamps: no service to host, ~$0.005 per audio minute, ~2.6 s per call; median 52 ms
//     (p90 113), 97.1% within 200 ms, but 100 ms rounding, ~50 ms early, 98.8% coverage (merges or drops a word now and then).
//   - THIS: FastConformer-Quran int8: median 53 ms (p90 167), 95.8% within 200 ms, 100% coverage, 80 ms frames, 175 MB
//     model, RTF 0.011 on one thread (Mac), 411 MB peak with 5 s chunks in Python.
//
// FALLBACK. Local comes first. If the model is missing, the run throws or exceeds RECITATION_ALIGNER_LOCAL_TIMEOUT_MS
// (120 s), or the cues fail validCues or cover under 85% of the words, server/word-alignment.js calls Gemini 3.5
// Transcribe (server/word-alignment-gemini.js, stored as `gemini-transcribe-v1`; sweeps later upgrade those rows to
// FastConformer). That call spends the daily TTS budget. RECITATION_ALIGNER=local|gemini|worker|off picks the engine.
//
// PIPELINE. m4a -> ffmpeg-static -> 16 kHz mono -> NeMo log-mel front end (numpy port, below) -> ONNX in ~5 s windows with
// 2 s of context each side, one lazily created session (intraOpNumThreads 1), released after RECITATION_ALIGNER_IDLE_MS
// of silence -> CTC Viterbi forced alignment of the words' BPE pieces -> `{ version, textHash, lineStarts, wordStarts }`.
import { execFile } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import process from 'node:process';
import { setImmediate as yieldLoop } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { ffmpegPath } from './recitation.js';
import { textHash, validCues } from './word-alignment-cues.js';

const run = promisify(execFile);

export const LOCAL_VERSION = 'fc-quran-int8-v1';
const MAX_SECONDS = 180;
const SR = 16_000;
const FRAME_SEC = 0.08; // the encoder subsamples 8x: one output frame per 80 ms
const FRAME_SAMPLES = 1280;
const BLANK = 1024;
const N_FFT = 512;
const HOP = 160;
const N_MELS = 80;
const CORE = Math.floor((5 * SR) / FRAME_SAMPLES) * FRAME_SAMPLES; // 5 s windows, on the frame grid
const CONTEXT = Math.floor((2 * SR) / FRAME_SAMPLES) * FRAME_SAMPLES;

const here = dirname(fileURLToPath(import.meta.url));
const modelDir = () => process.env.ALIGNER_MODEL_DIR || resolve(here, '..', '.cache', 'aligner');
export const localModelPresent = () =>
  existsSync(join(modelDir(), 'model_int8.onnx')) && existsSync(join(modelDir(), 'tokens.txt'));

// ── Front end ───────────────────────────────────────────────────────────────

// librosa.filters.mel(sr=16000, n_fft=512, n_mels=80, fmin=0, fmax=8000, norm='slaney'), as sparse triangles.
const hzToMel = (f) => (f < 1000 ? f / (200 / 3) : 15 + Math.log(f / 1000) / (Math.log(6.4) / 27));
const melToHz = (m) => (m < 15 ? (200 / 3) * m : 1000 * Math.exp((Math.log(6.4) / 27) * (m - 15)));
let frontEnd;
function buildFrontEnd() {
  const bins = N_FFT / 2 + 1;
  const fftFreqs = Array.from({ length: bins }, (_, i) => (i * SR) / N_FFT);
  const lo = hzToMel(0);
  const hi = hzToMel(SR / 2);
  const edges = Array.from({ length: N_MELS + 2 }, (_, i) =>
    melToHz(lo + ((hi - lo) * i) / (N_MELS + 1))
  );
  const filters = [];
  for (let m = 0; m < N_MELS; m++) {
    const [a, b, c] = [edges[m], edges[m + 1], edges[m + 2]];
    const weights = [];
    let first = -1;
    for (let k = 0; k < bins; k++) {
      const w =
        Math.max(0, Math.min((fftFreqs[k] - a) / (b - a), (c - fftFreqs[k]) / (c - b))) *
        (2 / (c - a));
      if (w > 0) {
        if (first < 0) first = k;
        weights.push(w);
      }
    }
    filters.push({ first, weights: Float64Array.from(weights) });
  }
  // Hann window of 400 (periodic), centred in the 512-point frame, like NeMo/torch.stft.
  const window = new Float64Array(N_FFT);
  for (let i = 0; i < 400; i++) window[56 + i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / 400);
  const cos = new Float64Array(N_FFT / 2);
  const sin = new Float64Array(N_FFT / 2);
  for (let i = 0; i < N_FFT / 2; i++) {
    cos[i] = Math.cos((2 * Math.PI * i) / N_FFT);
    sin[i] = -Math.sin((2 * Math.PI * i) / N_FFT);
  }
  const rev = new Uint16Array(N_FFT);
  for (let i = 0; i < N_FFT; i++) {
    let r = 0;
    for (let b = 0; b < 9; b++) r |= ((i >> b) & 1) << (8 - b);
    rev[i] = r;
  }
  return { filters, window, cos, sin, rev };
}

/** In-place radix-2 FFT of N_FFT points. */
function fft(re, im, { cos, sin, rev }) {
  for (let i = 0; i < N_FFT; i++) {
    const j = rev[i];
    if (j > i) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let size = 2; size <= N_FFT; size <<= 1) {
    const half = size >> 1;
    const step = N_FFT / size;
    for (let start = 0; start < N_FFT; start += size) {
      for (let k = 0; k < half; k++) {
        const wr = cos[k * step];
        const wi = sin[k * step];
        const a = start + k;
        const b = a + half;
        const tr = re[b] * wr - im[b] * wi;
        const ti = re[b] * wi + im[b] * wr;
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
      }
    }
  }
}

/** NeMo preprocessor: pre-emphasis 0.97, 512-point STFT (25 ms Hann, 10 ms hop), 80 slaney mels, log, per-feature normalisation. Returns (80, T) row-major. */
export function features(wave) {
  frontEnd ??= buildFrontEnd();
  const n = wave.length;
  const emphasised = new Float64Array(n);
  if (n) emphasised[0] = wave[0];
  for (let i = 1; i < n; i++) emphasised[i] = wave[i] - 0.97 * wave[i - 1];
  const T = 1 + Math.floor((n + 512 - N_FFT) / HOP);
  const mel = new Float64Array(T * N_MELS);
  const re = new Float64Array(N_FFT);
  const im = new Float64Array(N_FFT);
  const power = new Float64Array(N_FFT / 2 + 1);
  for (let t = 0; t < T; t++) {
    const start = t * HOP - 256; // centre=True, zero padding
    for (let i = 0; i < N_FFT; i++) {
      const at = start + i;
      re[i] = at >= 0 && at < n ? emphasised[at] * frontEnd.window[i] : 0;
      im[i] = 0;
    }
    fft(re, im, frontEnd);
    for (let k = 0; k <= N_FFT / 2; k++) power[k] = re[k] * re[k] + im[k] * im[k];
    for (let m = 0; m < N_MELS; m++) {
      const { first, weights } = frontEnd.filters[m];
      let sum = 0;
      for (let k = 0; k < weights.length; k++) sum += weights[k] * power[first + k];
      mel[t * N_MELS + m] = Math.log(sum + 2 ** -24);
    }
  }
  const out = new Float32Array(N_MELS * T);
  for (let m = 0; m < N_MELS; m++) {
    let mean = 0;
    for (let t = 0; t < T; t++) mean += mel[t * N_MELS + m];
    mean /= T;
    let variance = 0;
    for (let t = 0; t < T; t++) variance += (mel[t * N_MELS + m] - mean) ** 2;
    const std = Math.sqrt(variance / Math.max(1, T - 1)) + 1e-5;
    for (let t = 0; t < T; t++) out[m * T + t] = (mel[t * N_MELS + m] - mean) / std;
  }
  return { data: out, frames: T };
}

// ── Model ───────────────────────────────────────────────────────────────────

let loading = null;
let idleTimer = null;
let ort;
let tokens;
let tokenId;
let longestPiece = 1;

/** ONNX Runtime memory settings; RECITATION_ALIGNER_ORT is a JSON override for experiments. */
const sessionTuning = () => JSON.parse(process.env.RECITATION_ALIGNER_ORT || '{}');

async function load() {
  ort ??= await import('onnxruntime-node');
  const session = await ort.InferenceSession.create(join(modelDir(), 'model_int8.onnx'), {
    intraOpNumThreads: 1,
    interOpNumThreads: 1,
    executionProviders: ['cpu'],
    ...sessionTuning(),
  });
  tokens = readFileSync(join(modelDir(), 'tokens.txt'), 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => line.slice(0, line.lastIndexOf(' ')));
  tokenId = new Map(tokens.map((t, i) => [t, i]));
  longestPiece = Math.max(...tokens.map((t) => [...t].length));
  return session;
}

/** One session, created on first use and shared; released after a quiet spell so an idle API does not hold ~200 MB. */
async function getSession() {
  clearTimeout(idleTimer);
  loading ??= load().catch((error) => {
    loading = null;
    throw error;
  });
  const session = await loading;
  const idleMs = Number(process.env.RECITATION_ALIGNER_IDLE_MS ?? 120_000);
  idleTimer = setTimeout(() => releaseAlignerModel(), idleMs);
  idleTimer.unref?.();
  return session;
}

export async function releaseAlignerModel() {
  clearTimeout(idleTimer);
  const pending = loading;
  loading = null;
  if (pending) await (await pending.catch(() => null))?.release?.();
}

async function logProbs(session, wave) {
  const { data, frames } = features(wave);
  const out = await session.run({
    audio_signal: new ort.Tensor('float32', data, [1, N_MELS, frames]),
    length: new ort.Tensor('int64', BigInt64Array.from([BigInt(frames)]), [1]),
  });
  const lp = out.logprobs;
  return { data: lp.data, frames: lp.dims[1], vocab: lp.dims[2] };
}

/** Log-probs for the whole take, in ~5 s windows with 2 s of context so memory stays flat. Returns one Float32Array per window slice. */
async function emissions(session, wave) {
  if (wave.length <= 9 * SR) {
    const lp = await logProbs(session, wave);
    return { data: lp.data, frames: lp.frames, vocab: lp.vocab };
  }
  const parts = [];
  let vocab = 0;
  let frames = 0;
  for (let s = 0; s < wave.length; s += CORE) {
    const l = Math.max(0, s - CONTEXT);
    const r = Math.min(wave.length, s + CORE + CONTEXT);
    const lp = await logProbs(session, wave.subarray(l, r));
    vocab = lp.vocab;
    const skip = Math.floor((s - l) / FRAME_SAMPLES);
    let n = Math.floor(Math.min(CORE, wave.length - s) / FRAME_SAMPLES);
    if (wave.length - s < CORE) n += 1;
    n = Math.max(1, Math.min(n, lp.frames - skip));
    parts.push(lp.data.subarray(skip * vocab, (skip + n) * vocab));
    frames += n;
    await yieldLoop(); // keep /api/health responsive between windows
  }
  const data = new Float32Array(frames * vocab);
  let at = 0;
  for (const part of parts) {
    data.set(part, at);
    at += part.length;
  }
  return { data, frames, vocab };
}

// ── Text to pieces, CTC Viterbi ─────────────────────────────────────────────

/** Fewest-pieces segmentation of "▁" + word into tokens.txt pieces; characters no piece covers are dropped. */
export function pieces(word) {
  const s = [...`▁${word}`];
  const n = s.length;
  const INF = 1e9;
  const best = new Array(n + 1).fill(INF);
  const prev = new Array(n + 1).fill(0);
  best[0] = 0;
  const maxLen = Math.min(12, longestPiece);
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j <= Math.min(n, i + maxLen); j++) {
      if (tokenId.has(s.slice(i, j).join(''))) {
        const c = best[i] + 1;
        if (c < best[j]) {
          best[j] = c;
          prev[j] = i;
        }
      }
    }
    if (best[i + 1] >= INF) {
      best[i + 1] = best[i] + 100;
      prev[i + 1] = -i - 1;
    }
  }
  const out = [];
  for (let j = n; j > 0; ) {
    const i = prev[j] >= 0 ? prev[j] : -prev[j] - 1;
    if (prev[j] >= 0) out.push(tokenId.get(s.slice(i, j).join('')));
    j = i;
  }
  return out.reverse();
}

/** Standard CTC Viterbi. Returns, for each target token, the first frame it occupies. */
export function ctcFirstFrames({ data, frames: T, vocab }, target) {
  const L = target.length;
  const S = 2 * L + 1;
  const NEG = -1e30;
  const label = (s) => (s % 2 ? target[(s - 1) >> 1] : BLANK);
  const canSkip = (s) => s % 2 === 1 && s >= 3 && target[(s - 1) >> 1] !== target[(s - 3) >> 1];
  let dp = new Float64Array(S).fill(NEG);
  let next = new Float64Array(S);
  const back = new Uint8Array(T * S); // 0 stay, 1 from s-1, 2 from s-2
  dp[0] = data[BLANK];
  if (S > 1) dp[1] = data[label(1)];
  for (let t = 1; t < T; t++) {
    const row = t * vocab;
    for (let s = 0; s < S; s++) {
      let bestScore = dp[s];
      let arg = 0;
      if (s >= 1 && dp[s - 1] > bestScore) {
        bestScore = dp[s - 1];
        arg = 1;
      }
      if (s >= 2 && canSkip(s) && dp[s - 2] > bestScore) {
        bestScore = dp[s - 2];
        arg = 2;
      }
      next[s] = bestScore + data[row + label(s)];
      back[t * S + s] = arg;
    }
    [dp, next] = [next, dp];
  }
  let s = S === 1 || dp[S - 1] >= dp[S - 2] ? S - 1 : S - 2;
  const first = new Array(L).fill(-1);
  for (let t = T - 1; t >= 0; t--) {
    if (s % 2 === 1) first[(s - 1) >> 1] = t; // walking backwards: the last assignment is the earliest frame
    s -= back[t * S + s];
  }
  return first;
}

// ── Public ──────────────────────────────────────────────────────────────────

async function decode16k(audio) {
  const dir = await mkdtemp(join(tmpdir(), 'align-'));
  try {
    const src = join(dir, 'in.m4a');
    await writeFile(src, audio);
    const { stdout } = await run(
      await ffmpegPath(),
      [
        '-v',
        'error',
        '-i',
        src,
        '-t',
        String(MAX_SECONDS + 1),
        '-ac',
        '1',
        '-ar',
        String(SR),
        '-f',
        's16le',
        'pipe:1',
      ],
      { encoding: 'buffer', timeout: 30_000, maxBuffer: (MAX_SECONDS + 2) * SR * 2 }
    );
    const wave = new Float32Array(Math.floor(stdout.length / 2));
    for (let i = 0; i < wave.length; i++) wave[i] = stdout.readInt16LE(i * 2) / 32768;
    return wave;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Same contract as the worker: `{ version, textHash, lineStarts, wordStarts }` for the exact delivery file, or null. */
export async function alignLocal({ audio, lines, duration }) {
  if (duration > MAX_SECONDS || !localModelPresent()) return null;
  const wave = await decode16k(audio);
  if (!wave.length || wave.length > MAX_SECONDS * SR) return null;
  const session = await getSession();
  const lp = await emissions(session, wave);
  await yieldLoop();

  const words = lines.map((line) => line.trim().split(/\s+/u));
  const target = [];
  const ranges = [];
  for (const word of words.flat()) {
    const ids = pieces(word);
    ranges.push(ids.length ? target.length : -1);
    target.push(...ids);
  }
  if (!target.length || target.length > lp.frames) return null;
  const first = ctcFirstFrames(lp, target);
  const starts = ranges.map((at) =>
    at < 0 || first[at] < 0 ? null : Math.round(first[at] * FRAME_SEC * 1000) / 1000
  );

  const wordStarts = [];
  let k = 0;
  for (const line of words) wordStarts.push(starts.slice(k, (k += line.length)));
  // A line starts at its first known word (the first line at 0), as the worker's cues do.
  const lineStarts = wordStarts.map((line, i) =>
    i === 0 ? 0 : (line.find((x) => x !== null) ?? null)
  );
  const cues = { version: LOCAL_VERSION, textHash: textHash(lines), lineStarts, wordStarts };
  return validCues(cues, lines, wave.length / SR + 0.1) ? cues : null;
}
