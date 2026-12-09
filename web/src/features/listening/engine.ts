// Turns playback state into sound. Mock source: a timer walks the words.
// Recordings use the media clock for word and verse cues. Live streams follow the current verse.
import { useEffect, useRef } from 'react';
import { usePlayback } from '@components/playback';
import { usePrefs } from '@core/hooks';
import { api } from '@core/api';
import { sourceOf } from '@core/sources';
import { words } from '@core/logic/arabic';
import type { Poem, RecitationSource } from '@core/types';
import { DEFAULT_VOICE } from '@core/voices';
import { openLiveStream, unlockAudio, type LiveStream } from './liveStream';
import { liveCuePosition, type LiveCue } from '@core/logic/liveCues';
import { fillWordStarts } from '@core/logic/cueFill';

const WORD_MS = 420;
const BREATH_MS = 900; // pauseLines: the rest after each bayt

let audio: HTMLAudioElement | null = null;
let loaded: {
  poemId: string;
  voice: string;
  mode: RecitationSource;
  starts: number[];
  wordStarts?: (number | null)[][];
  liveCues?: LiveCue[];
  objectUrl: string;
} | null = null;

/** A tenth of a second of silence. Playing it inside the tap that starts listening unlocks the element on iOS Safari. */
function silence() {
  const n = 2400;
  const b = new DataView(new ArrayBuffer(44 + n * 2));
  const w = (o: number, t: string) => [...t].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); b.setUint32(4, 36 + n * 2, true); w(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true);
  b.setUint32(24, 24000, true); b.setUint32(28, 48000, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true); w(36, 'data'); b.setUint32(40, n * 2, true);
  return URL.createObjectURL(new Blob([b], { type: 'audio/wav' }));
}
const element = () => (audio ??= Object.assign(new Audio(), { preload: 'auto' }));
const lineAt = (starts: number[], t: number) => starts.reduce((acc, s, i) => (s <= t ? i : acc), 0);

/** Keep the last reliable word active until the next cue on this verse. */
function wordAt(starts: (number | null)[] | undefined, time: number) {
  return starts?.reduce<number>((word, start, index) =>
    start !== null && start <= time ? index : word, -1) ?? -1;
}

/** Puts a recording (a URL the browser can fetch, or a ready blob) into the element and waits until it can play. */
async function loadFile(poem: Poem, voice: string, mode: RecitationSource, starts: number[], source: string | Blob, signal: AbortSignal, cues?: { wordStarts?: (number | null)[][]; liveCues?: LiveCue[] }) {
  let blob: Blob;
  if (typeof source === 'string') {
    const res = await fetch(source, { signal });
    if (!res.ok) throw new Error(`audio ${res.status}`);
    blob = await res.blob(); // a blob, so seeking never depends on range requests
  } else blob = source;
  signal.throwIfAborted();
  const objectUrl = URL.createObjectURL(blob);
  const a = element();
  try {
    await new Promise<void>((resolve, reject) => {
      const listeners = new AbortController();
      const once = { once: true, signal: listeners.signal };
      const finish = (error?: unknown) => {
        listeners.abort();
        if (error) reject(error);
        else resolve();
      };
      a.addEventListener('loadedmetadata', () => finish(), once);
      a.addEventListener('error', () => finish(new Error('audio decode')), once);
      signal.addEventListener('abort', () => finish(signal.reason), once);
      a.src = objectUrl;
      a.load();
    });
    signal.throwIfAborted();
  } catch (error) {
    URL.revokeObjectURL(objectUrl);
    throw error;
  }
  if (loaded) URL.revokeObjectURL(loaded.objectUrl);
  const matched = cues?.wordStarts?.map((line, index) =>
    line.length === words(poem.lines[index]?.ar ?? '').length ? line : []);
  // A word the aligner could not place would never glow, with the line holding the previous word around it: infer its
  // start from its neighbours instead (known cues are never moved).
  const wordStarts = matched && fillWordStarts(matched, poem.lines.map((l) => l.ar), starts, a.duration);
  loaded = { poemId: poem.id, voice, mode, starts, wordStarts, liveCues: cues?.liveCues, objectUrl };
}

/** What the player drives, whichever way the sound arrives: the stored file or the Live stream. */
interface Track {
  play(): Promise<void> | void;
  pause(): void;
  position(): { line: number; word: number };
  ended(): boolean;
  onEnded(cb: () => void): () => void;
}
const fileTrack = (): Track => {
  const a = element();
  return {
    play: () => a.play(),
    pause: () => a.pause(),
    position: () => {
      const time = a.currentTime;
      const line = lineAt(loaded?.starts ?? [0], loaded?.wordStarts ? time : time + 0.05);
      if (loaded?.liveCues?.length) return liveCuePosition(loaded.liveCues, time, line);
      return { line, word: wordAt(loaded?.wordStarts?.[line], time) };
    },
    ended: () => a.ended,
    onEnded(cb) { a.addEventListener('ended', cb); return () => a.removeEventListener('ended', cb); },
  };
};
const streamTrack = (s: LiveStream): Track => ({
  play: () => s.play(),
  pause: () => s.pause(),
  position: () => s.position(),
  ended: () => false,
  onEnded(cb) { s.onEnded(cb); return () => s.onEnded(() => undefined); },
});

/** Poems whose Live stream was refused or cut short: they play through REST from then on. */
let restOnly: { poemId: string; voice: string } | null = null;
let stream: { poemId: string; voice: string; mode: RecitationSource; s: LiveStream } | null = null;
function dropStream() {
  stream?.s.stop();
  stream = null;
}

// Test hook: lets journeys (and a person with the console open under automation) see which path is sounding.
if (typeof window !== 'undefined' && (import.meta.env.DEV || navigator.webdriver)) {
  (window as unknown as { __listening: () => unknown }).__listening = () => ({
    path: stream ? 'live' : loaded ? 'file' : 'none',
    firstSoundMs: stream?.s.firstSoundMs ?? null,
    streamElapsed: stream?.s.elapsed() ?? null,
    streamComplete: stream?.s.complete() ?? null,
    audioTime: audio?.currentTime ?? null,
    audioPaused: audio?.paused ?? null,
    audioReady: audio?.readyState ?? null,
    starts: loaded?.starts ?? null,
  });
}

export function useEngine(poem: Poem | undefined) {
  const { status, line, word, poemId, voice, hasTimings, send } = usePlayback();
  const prefs = usePrefs().data;
  const pauseLines = prefs?.pauseLines ?? false;
  const mode = prefs?.recitationSource ?? 'auto';
  const lineRef = useRef(line);
  lineRef.current = line;
  const wordRef = useRef(word);
  wordRef.current = word;
  const breath = useRef<number | null>(null);
  const live = sourceOf('tts') === 'live';

  // Live: loading → find the sound (stored recording, else the Gemini Live stream, else REST), then play.
  useEffect(() => {
    if (!live || status !== 'loading' || !poem || poemId !== poem.id) return;
    let dead = false;
    let adopted = false;
    const abort = new AbortController();
    const a = element();
    const silent = silence();
    unlockAudio(); // inside the tap: iOS only lets sound start from a gesture
    const have = () => !!loaded && loaded.poemId === poem.id && loaded.voice === voice && loaded.mode === mode && loaded.objectUrl === a.src;
    if (!have()) {
      a.src = silent;
      a.play().catch(() => undefined);
    }
    const lines = poem.lines.map((l) => l.ar);
    (async () => {
      // A stream that finished for this poem and voice becomes a plain file, so replays and seeks cost nothing.
      if (!have() && stream && stream.poemId === poem.id && stream.voice === voice && stream.mode === mode) {
        const w = stream.s.wav();
        if (w) await loadFile(poem, voice, mode, w.starts, w.blob, abort.signal, { liveCues: w.cues });
      }
      if (!have()) {
        dropStream();
        // auto: stored, else Live, else REST. live: only the stream, even when a recording is stored. rest: stored, else generate.
        const rest = mode === 'rest' || (restOnly?.poemId === poem.id && restOnly.voice === voice);
        const stored = mode === 'live' ? null : await api.tts.stored(poem.id, voice).catch(() => null);
        if (dead) return;
        const viaRest = async () => {
          const r = await api.tts.recitation(poem.id, voice); // generates and stores on a miss
          if (!r.url) throw new Error('no audio');
          await loadFile(poem, voice, mode, r.lineStarts, r.url, abort.signal, { wordStarts: r.wordStarts });
        };
        if (stored) await loadFile(poem, voice, mode, stored.lineStarts, stored.url!, abort.signal, { wordStarts: stored.wordStarts });
        else if (rest) await viaRest();
        else {
          try {
            const s = await openLiveStream(lines, lineRef.current, voice, abort);
            if (dead) { s.stop(); return; }
            stream = { poemId: poem.id, voice, mode, s };
            // Live sometimes answers with an apology instead of the poem. Stop it; auto then plays REST, live shows Try again.
            s.onFail(() => {
              dropStream();
              element().pause();
              if (mode === 'live') return send({ type: 'LOAD_FAILED' }); // Live only: Try again
              restOnly = { poemId: poem.id, voice };
              send({ type: 'SEEK_LINE', line: lineRef.current });
            });
          } catch {
            if (dead) return;
            if (mode === 'live') throw new Error('live failed'); // Live only: no quiet fallback
            await viaRest();
          }
        }
      } else dropStream();
      if (dead) return;
      adopted = true;
      if (loaded && !stream) {
        const seekLine = lineRef.current;
        const cue = seekLine > 0 ? loaded.liveCues?.find(({ line, word }) => line === seekLine && word === 0) : undefined;
        a.currentTime = cue?.start ?? loaded.starts[seekLine] ?? 0;
      }
      send({
        type: 'LOADED',
        hasTimings: !!(stream || loaded?.liveCues?.length || loaded?.wordStarts?.some((row) => row.some((cue) => cue !== null))),
      });
    })().catch(() => { if (!dead) send({ type: 'LOAD_FAILED' }); }).finally(() => URL.revokeObjectURL(silent));
    return () => { dead = true; if (!adopted) abort.abort(); };
  }, [live, status, poem, poemId, voice, mode, send]);

  // Playback and highlighting follow the active track.
  useEffect(() => {
    if (!live || !poem || poemId !== poem.id) return;
    const a = element();
    const activeStream = stream?.poemId === poem.id && stream.voice === voice ? stream : null;
    const activeFile = loaded?.poemId === poem.id && loaded.voice === voice && loaded.objectUrl === a.src ? loaded : null;
    const track = activeStream ? streamTrack(activeStream.s) : fileTrack();
    if (status !== 'playing') {
      if (status !== 'loading') track.pause();
      return;
    }
    // A paused take stays paused when the preference changes. On resume, load the requested source.
    if ((activeStream ?? activeFile)?.mode !== mode) {
      track.pause();
      send({ type: 'SEEK_LINE', line: lineRef.current });
      return;
    }
    if (activeStream) a.pause(); // the iOS silence must not keep sounding under a stream
    let active = true;
    const onStall = () => { if (active) send({ type: 'STALL' }); };
    void Promise.resolve(track.play()).catch(onStall);
    const offEnded = track.onEnded(() => send({ type: 'ENDED' }));
    if (!activeStream) a.addEventListener('error', onStall);
    const update = () => {
      if (breath.current) return;
      const at = track.position();
      // Updated transcript estimates can move a word boundary behind the playhead.
      if (activeStream && at.line === lineRef.current && at.word < wordRef.current) return;
      const nextLine = at.line > lineRef.current;
      if (!nextLine && (at.line !== lineRef.current || at.word === wordRef.current)) return;
      send({ type: 'TICK', ...at });
      if (nextLine && pauseLines && !track.ended()) {
        track.pause();
        breath.current = window.setTimeout(() => { breath.current = null; void Promise.resolve(track.play()).catch(onStall); }, BREATH_MS);
      }
    };
    update();
    const tick = window.setInterval(update, hasTimings ? 32 : 80);
    return () => {
      active = false;
      window.clearInterval(tick);
      if (breath.current !== null) {
        window.clearTimeout(breath.current);
        breath.current = null;
      }
      offEnded();
      a.removeEventListener('error', onStall);
    };
  }, [live, status, poem, poemId, voice, mode, pauseLines, hasTimings, send]);

  // Leaving the player stops the sound.
  useEffect(() => () => { if (live) { element().pause(); dropStream(); if (breath.current) window.clearTimeout(breath.current); } }, [live]);

  // loading → playing (mock fetch). A voice named in localStorage 'mock.failVoice' fails, to show 3.11.
  useEffect(() => {
    if (live || status !== 'loading' || !poem || poemId !== poem.id) return;
    const t = window.setTimeout(() => {
      {
        if (localStorage.getItem('mock.ttsFail') === '1') return send({ type: 'LOAD_FAILED' });
        const failing = localStorage.getItem('mock.failVoice');
        if (failing && failing === voice) {
          const prev = localStorage.getItem('mock.prevVoice') ?? DEFAULT_VOICE;
          return send({ type: 'VOICE_FAILED', voice, previous: prev });
        }
        send({ type: 'LOADED', hasTimings: localStorage.getItem('mock.noTimings') !== '1' });
      }
    }, 300);
    return () => window.clearTimeout(t);
  }, [live, status, poem, poemId, voice, send]);

  // playing: advance word by word, line by line.
  // 'mock.stall' in localStorage stalls once on reaching line 2, to show 3.9.
  const stalled = useRef(false);
  useEffect(() => {
    if (live || status !== 'playing' || !poem || poemId !== poem.id) return;
    if (line === 1 && !stalled.current && localStorage.getItem('mock.stall') === '1') {
      stalled.current = true;
      send({ type: 'STALL' });
      return;
    }
    const count = words(poem.lines[line]?.ar ?? '').length;
    if (!hasTimings) {
      // Verse fallback (3.10): no word timing, so move a line at a time.
      const t = window.setTimeout(() => {
        if (line + 1 < poem.lines.length) send({ type: 'TICK', line: line + 1, word: -1 });
        else send({ type: 'ENDED' });
      }, count * WORD_MS);
      return () => window.clearTimeout(t);
    }
    const t = window.setTimeout(() => {
      const w = Math.max(word, 0);
      if (w + 1 < count) send({ type: 'TICK', line, word: w + 1 });
      else if (line + 1 < poem.lines.length) send({ type: 'TICK', line: line + 1, word: 0 });
      else send({ type: 'ENDED' });
    }, WORD_MS);
    return () => window.clearTimeout(t);
  }, [live, status, poem, poemId, line, word, hasTimings, send]);
}
