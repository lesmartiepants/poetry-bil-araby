// Gemini Live streaming playback, ported from the old app (src/utils/liveAudioStream.js).
// The server forwards each PCM chunk (16-bit mono, 24 kHz) as a server-sent event; every chunk is
// scheduled into Web Audio the moment it arrives, so the first sound does not wait for the whole recitation.
// The server also sends estimates derived from Gemini's transcript. Fall back to verse timing until they arrive.
import { api } from '@core/api';
import { normalizeArabic } from '@core/logic/arabic';
import type { TranscriptWordTiming } from '../../../../src/utils/alignTranscriptTimings.js';
import { liveCuePosition, prepareLiveCues, type LiveCue } from '@core/logic/liveCues';

const RATE = 24000;
/** Seconds per Arabic letter while the length is still unknown; replaced by the real figure once the stream ends. */
const GUESS_SECONDS_PER_LETTER = 0.15; // measured on the real Live API: ~0.17 for a slow, serious recitation

let ctx: AudioContext | null = null;
/** Create or resume the shared AudioContext. Call inside the tap that starts listening (iOS Safari blocks it otherwise). */
export function unlockAudio(): AudioContext | null {
  try {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    ctx ??= new Ctor();
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

const letters = (l: string) => Math.max(1, l.replace(/[\sً-ٰٟـ]/g, '').length);

/** Where each line starts, in seconds, sharing `seconds` out by letters (the server does the same for REST audio). */
export function startsByLetters(lines: string[], seconds: number): number[] {
  const w = lines.map(letters);
  const total = w.reduce((a, b) => a + b, 0);
  let at = 0;
  return w.map((x) => {
    const s = Math.round(at * 100) / 100;
    at += (x / total) * seconds;
    return s;
  });
}

function pcmToWav(pcm: Int16Array): Blob {
  const head = new DataView(new ArrayBuffer(44));
  const w = (o: number, t: string) => [...t].forEach((c, i) => head.setUint8(o + i, c.charCodeAt(0)));
  const bytes = pcm.length * 2;
  w(0, 'RIFF'); head.setUint32(4, 36 + bytes, true); w(8, 'WAVEfmt '); head.setUint32(16, 16, true);
  head.setUint16(20, 1, true); head.setUint16(22, 1, true); head.setUint32(24, RATE, true); head.setUint32(28, RATE * 2, true);
  head.setUint16(32, 2, true); head.setUint16(34, 16, true); w(36, 'data'); head.setUint32(40, bytes, true);
  return new Blob([head, pcm], { type: 'audio/wav' });
}

function toInt16(b64: string): Int16Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Int16Array(bytes.buffer, 0, Math.floor(bin.length / 2));
}

type Event = {
  meta?: unknown;
  chunk?: string;
  transcript?: string;
  partialTimings?: TranscriptWordTiming[];
  wordTimings?: TranscriptWordTiming[];
  done?: boolean;
  reason?: string;
  error?: string;
};
async function readEvents(body: ReadableStream<Uint8Array>, on: (e: Event) => void) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let sep: number;
    while ((sep = buf.indexOf('\n\n')) !== -1) {
      const raw = buf.slice(0, sep);
      buf = buf.slice(sep + 2);
      for (const line of raw.split('\n')) {
        if (!line.startsWith('data:')) continue;
        try { on(JSON.parse(line.slice(5).trim()) as Event); } catch { /* a partial or foreign line */ }
      }
    }
  }
}

const WORD_INSTRUCTION = 'Pronounce the single Arabic word in the user message exactly once. Use clear Modern Standard Arabic and respect its vowel marks. Begin directly with the word and stop after it. No introduction, explanation, translation, repetition, or extra speech.';
const wordText = (text: string) => text.trim().replace(/^\p{P}+|\p{P}+$/gu, '');
const comparableWord = (text: string) => normalizeArabic(wordText(text).replace(/\p{Cf}/gu, ''));

/** Buffer the word until the transcript confirms that no other speech would play. */
export async function openWordStream(word: string, voice: string, abort: AbortController, audio: AudioContext) {
  const text = wordText(word);
  const expected = comparableWord(text);
  if (!/^\p{Script=Arabic}+$/u.test(expected)) throw new Error('Expected one Arabic word');

  const { signal } = abort;
  const res = await api.tts.live(text, voice, signal, WORD_INSTRUCTION);
  const chunks: Int16Array[] = [];
  let samples = 0;
  let transcript = '';
  let complete = false;
  let streamError: string | undefined;
  await readEvents(res.body!, (event) => {
    if (signal.aborted) return;
    if (event.chunk) {
      const chunk = toInt16(event.chunk);
      samples += chunk.length;
      if (samples > RATE * 6) { abort.abort(); return; }
      chunks.push(chunk);
    } else if (event.transcript) {
      transcript += event.transcript;
    } else if (event.done) {
      complete = !event.reason || event.reason === 'complete';
    } else if (event.error) {
      streamError = event.error;
    }
  });
  signal.throwIfAborted();
  if (streamError || !complete || !samples || comparableWord(transcript) !== expected) {
    throw new Error('The recording did not finish with just the selected word');
  }

  const buffer = audio.createBuffer(1, samples, RATE);
  const channel = buffer.getChannelData(0);
  let offset = 0;
  for (const chunk of chunks) {
    for (const sample of chunk) channel[offset++] = sample / 32768;
  }

  const source = audio.createBufferSource();
  source.buffer = buffer;
  let playing = false;
  let ended: (() => void) | undefined;
  let failed: (() => void) | undefined;
  source.onended = () => { playing = false; ended?.(); };
  return {
    play() {
      source.connect(audio.destination);
      source.start();
      playing = true;
      void audio.resume().catch(() => failed?.());
    },
    stop() {
      source.onended = null;
      if (playing) { source.stop(); playing = false; }
      source.disconnect();
    },
    onEnded(cb: () => void) { ended = cb; },
    onFail(cb: () => void) { failed = cb; },
  };
}

export interface LiveStream {
  /** The first line this stream reads from (it starts where the listener is). */
  fromLine: number;
  play(): void;
  pause(): void;
  /** The verse and, where available, the word at the audio playhead. */
  position(): { line: number; word: number };
  /** Seconds of audio played so far. */
  elapsed(): number;
  /** Every chunk has arrived. */
  complete(): boolean;
  /** Fires once, when the last scheduled sound has played. */
  onEnded(cb: () => void): void;
  /** Fires once if the audio turns out not to be the recitation (a refusal, or far too short). The stream has already stopped. */
  onFail(cb: () => void): void;
  /** The whole recitation as a WAV once complete and read from line 0, otherwise null. */
  wav(): { blob: Blob; starts: number[]; cues: LiveCue[] } | null;
  stop(): void;
  /** Milliseconds from the request to the first scheduled sound (for diagnostics). */
  firstSoundMs: number;
}

/**
 * Opens the stream for `lines[fromLine..]` and resolves once the first chunk is scheduled.
 * Rejects if nothing was playable (so the caller can fall back to REST); after the first chunk,
 * a failure just ends the audio with what has arrived.
 */
export async function openLiveStream(lines: string[], fromLine: number, voice: string, abort: AbortController): Promise<LiveStream> {
  const audio = unlockAudio();
  if (!audio) throw new Error('no Web Audio');
  const t0 = performance.now();
  const spoken = lines.slice(fromLine);
  const lineWeights = spoken.map(letters);
  const totalWeight = lineWeights.reduce((sum, count) => sum + count, 0);
  const liveCues = prepareLiveCues(spoken, fromLine);
  const res = await api.tts.live(spoken.join('\n'), voice, abort.signal);

  const chunks: Int16Array[] = [];
  let samples = 0;
  let nextTime = 0;
  let startAt = -1;
  let gap = 0;
  let pending = 0;
  let inputDone = false;
  let stopped = false;
  let ended = false;
  let endCb: (() => void) | null = null;
  let failCb: (() => void) | null = null;
  let heard = '';
  const expected = totalWeight / 3.5; // seconds, at about 3.5 letters a second
  const sources = new Set<AudioBufferSourceNode>();
  const out = audio.createGain();
  out.connect(audio.destination);

  const maybeEnd = () => {
    if (inputDone && pending <= 0 && !stopped && !ended) {
      ended = true;
      endCb?.();
    }
  };
  const push = (pcm: Int16Array) => {
    if (stopped || !pcm.length) return;
    const buf = audio.createBuffer(1, pcm.length, RATE);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < pcm.length; i++) ch[i] = pcm[i] / 32768;
    const src = audio.createBufferSource();
    src.buffer = buf;
    src.connect(out);
    const now = audio.currentTime;
    const before = nextTime;
    if (nextTime < now + 0.05) nextTime = now + 0.05;
    if (startAt < 0) startAt = nextTime;
    else if (nextTime > before) gap += nextTime - before; // an underrun: the clock must not count the silence
    src.start(nextTime);
    nextTime += buf.duration;
    pending++;
    sources.add(src);
    src.onended = () => { sources.delete(src); pending--; maybeEnd(); };
    chunks.push(pcm);
    samples += pcm.length;
  };

  const stream: LiveStream = {
    fromLine,
    firstSoundMs: 0,
    play: () => { if (!stopped) void audio.resume(); },
    pause: () => { if (!stopped) void audio.suspend(); },
    elapsed: () => (startAt < 0 ? 0 : Math.max(0, audio.currentTime - startAt - gap)),
    complete: () => inputDone,
    position() {
      const total = inputDone ? samples / RATE : null;
      const spl = total ? total / totalWeight : GUESS_SECONDS_PER_LETTER;
      const t = this.elapsed();
      let at = 0;
      let idx = 0;
      for (let i = 0; i < lineWeights.length; i++) {
        if (at > t + 0.05) break;
        idx = i;
        at += lineWeights[i] * spl;
      }
      return liveCuePosition(liveCues.read(), t, fromLine + idx);
    },
    onEnded: (cb) => { endCb = cb; },
    onFail: (cb) => { failCb = cb; },
    wav: () => {
      if (!inputDone || fromLine !== 0 || !samples) return null;
      const all = new Int16Array(samples);
      let o = 0;
      for (const c of chunks) { all.set(c, o); o += c.length; }
      return { blob: pcmToWav(all), starts: startsByLetters(lines, samples / RATE), cues: liveCues.read() };
    },
    stop() {
      stopped = true;
      abort.abort();
      for (const s of sources) { try { s.stop(); } catch { /* already stopped */ } }
      sources.clear();
      out.disconnect();
    },
  };

  await new Promise<void>((ok, bad) => {
    let first = false;
    void readEvents(res.body!, (e) => {
      if (e.chunk) {
        push(toInt16(e.chunk));
        if (!first) { first = true; stream.firstSoundMs = Math.round(performance.now() - t0); ok(); }
      } else if (e.transcript) {
        heard += e.transcript;
        // A recitation is Arabic. Plain English words mean the model declined and read out an apology.
        if (/[A-Za-z]{4,}/.test(heard) && first) { stream.stop(); failCb?.(); }
      } else if (e.partialTimings) {
        liveCues.update(e.partialTimings);
      } else if (e.done) {
        if (e.wordTimings?.length) liveCues.update(e.wordTimings);
        inputDone = true;
        if (!first) bad(new Error('live: no audio'));
        // Backstop: audio far shorter than the poem needs (a quarter of the expected length) is not the poem.
        else if (!stopped && samples / RATE < expected * 0.2) { stream.stop(); failCb?.(); return; }
        maybeEnd();
      } else if (e.error) {
        if (!first) bad(new Error(e.error));
        inputDone = true;
        maybeEnd();
      }
    }).then(() => {
      if (!first) bad(new Error('live: stream closed'));
      inputDone = true;
      maybeEnd();
    }, (err) => {
      if (!first) bad(err as Error);
      inputDone = true;
      maybeEnd();
    });
  });
  return stream;
}
