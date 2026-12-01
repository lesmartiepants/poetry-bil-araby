// The player that takes the dock's place while listening (3.1–3.11).
import { useRef, useState } from 'react';
import { Mark, Pause, Play, Retry } from '@ds/icons';
import { Segmented, Sheet, Toast, WalkthroughHint } from '@ds/primitives';
import { usePlayback } from '@components/playback';
import { usePrefs, useSetPrefs } from '@core/hooks';
import { DEFAULT_VOICE, FEMALE_VOICES, MALE_VOICES } from '@core/voices';
import type { Poem, RecitationSource, Voice } from '@core/types';
import { useEngine } from './engine';
import './listening.css';

export interface PlayerProps { poem: Poem; onMark: () => void; onRetry: () => void; markHint?: { text: string; onDismiss: () => void } }

export function Player({ poem, onMark, onRetry, markHint }: PlayerProps) {
  useEngine(poem);
  const pb = usePlayback();
  const markButton = useRef<HTMLButtonElement>(null);
  const [voiceOpen, setVoiceOpen] = useState(false);
  // One button: cancel while loading, pause while playing, retry on error, play otherwise.
  const main = pb.status === 'loading'
    ? {
        label: 'Loading',
        icon: (
          <span className="player__loading" aria-hidden="true">
            <svg viewBox="0 0 22 22" width="22" height="22">
              <path d="M11 1 L13.3 5.6 L18 4 L16.4 8.7 L21 11 L16.4 13.3 L18 18 L13.3 16.4 L11 21 L8.7 16.4 L4 18 L5.6 13.3 L1 11 L5.6 8.7 L4 4 L8.7 5.6 Z" />
            </svg>
          </span>
        ),
        act: () => pb.send({ type: 'STOP' }),
      }
    : pb.status === 'error'
      ? { label: 'Try again', icon: <Retry />, act: onRetry }
      : pb.status === 'playing'
        ? { label: 'Pause', icon: <Pause />, act: () => pb.send({ type: 'PAUSE' }) }
        : { label: 'Play', icon: <Play />, act: () => pb.send({ type: 'RESUME' }) };
  const loading = pb.status === 'loading';
  const segs = poem.lines.length;

  return (
    <>
      <nav aria-label="Now playing" className="player">
        <div className="player__mark-anchor">
          <button ref={markButton} className="player__mark" aria-label="More actions" onClick={onMark}><Mark size={31} colour="var(--c-accent)" /></button>
          {markHint && !voiceOpen && (
            <WalkthroughHint anchor={markButton} align="start" onAction={onMark} onDismiss={markHint.onDismiss}>{markHint.text}</WalkthroughHint>
          )}
        </div>
        <div className="player__mid">
          <div className="row between player__labels">
            <span style={{ color: 'var(--c-accent)' }}>
              {loading ? <span role="status">PREPARING AUDIO…</span> : `LINE ${pb.line + 1} OF ${segs}`}
            </span>
            <button className="player__voice" aria-label={`Voice, ${pb.voice}`} aria-haspopup="dialog" onClick={() => setVoiceOpen(true)}>
              VOICE <span aria-hidden="true">▾</span>
            </button>
          </div>
          <div className="player__segs" aria-hidden>
            {poem.lines.map((_, i) => <span key={i} className={i < pb.line ? 'seg-done' : i === pb.line ? 'seg-now' : ''} />)}
          </div>
        </div>
        <button className="player__pp" aria-label={main.label} onClick={main.act}>{main.icon}</button>
      </nav>
      {voiceOpen && <VoiceSheet onClose={() => setVoiceOpen(false)} />}
      <PlaybackNotices />
    </>
  );
}

/** 3.3 Voice sheet: every voice, grouped Female and Male, under Gemini names. */
export function VoiceSheet({ onClose }: { onClose: () => void }) {
  const pb = usePlayback();
  const setPrefs = useSetPrefs();
  const pick = (v: Voice) => {
    try { localStorage.setItem('mock.prevVoice', pb.voice); } catch { /* ignore */ }
    pb.send({ type: 'SWITCH_VOICE', voice: v.name });
    setPrefs.mutate({ voice: v.name }); // the last voice picked becomes the default
  };
  const source = usePrefs().data?.recitationSource ?? 'auto';
  const pickSource = (s: RecitationSource) => {
    setPrefs.mutate({ recitationSource: s }); // remembered like the voice
  };
  const group = (title: string, ar: string, list: Voice[]) => (
    <>
      <div className="row between voice-group"><span>{title} · <span lang="ar" className="ar" style={{ fontSize: 13 }}>{ar}</span></span><span>{list.length}</span></div>
      <div role="radiogroup" aria-label={`${title[0]}${title.slice(1).toLowerCase()} voices`}>
        {list.map((v) => (
          <button key={v.name} role="radio" aria-checked={pb.voice === v.name} className="voice-row" onClick={() => pick(v)}>
            <span className={`radio${pb.voice === v.name ? ' radio--on' : ''}`} />
            <span className="voice-row__name">{v.name}</span><span className="voice-row__desc">{v.descriptor}</span>
            {pb.voice === v.name && <span className="voice-row__tag">{pb.status === 'playing' ? 'PLAYING' : 'SELECTED'}</span>}
            {pb.failedVoice === v.name && <span className="voice-row__tag voice-row__tag--bad">NOT AVAILABLE</span>}
          </button>
        ))}
      </div>
    </>
  );
  return (
    <Sheet label="Choose a voice" onClose={onClose}>
      <div className="sheet__head"><span className="t-eyebrow t-eyebrow--accent">VOICE · {FEMALE_VOICES.length + MALE_VOICES.length}</span><span lang="ar" className="t-title-ar" style={{ fontSize: 20 }}>القارئ</span></div>
      <p className="t-note">Tap a voice to switch; the line restarts in it. The last one you pick stays your default.</p>
      <div className="source-pick">
        <span className="t-eyebrow">SOURCE</span>
        <Segmented label="Recitation source" value={source} onChange={pickSource} options={[{ value: 'auto', label: 'AUTO' }, { value: 'live', label: 'LIVE' }, { value: 'rest', label: 'REST' }]} />
      </div>
      {group('MALE', 'رجال', MALE_VOICES)}
      {group('FEMALE', 'نساء', FEMALE_VOICES)}
    </Sheet>
  );
}

function PlaybackNotices() {
  const pb = usePlayback();
  if (pb.failedVoice) return <Toast alert action="OK" onAction={() => pb.send({ type: 'RESUME' })}>{pb.failedVoice} isn’t available now. Still reciting in {pb.voice}.</Toast>;
  if (pb.status === 'stalled') return <Toast alert action="RESUME" onAction={() => pb.send({ type: 'RESUME' })}>The recitation stopped. Resume from line {pb.line + 1}.</Toast>;
  return null;
}

/** The default voice from prefs, for starting playback. */
export function useDefaultVoice() {
  return usePrefs().data?.voice ?? DEFAULT_VOICE;
}
