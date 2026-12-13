import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Chevron, Pause, Play, Retry } from '@ds/icons';
import { Segmented, Toast } from '@ds/primitives';
import { useDismissable } from '@ds/dismissable';
import { usePlayback } from '@components/playback';
import { usePrefs, useSetPrefs } from '@core/hooks';
import { words } from '@core/logic/arabic';
import { DEFAULT_VOICE, FEMALE_VOICES, MALE_VOICES } from '@core/voices';
import type { Poem, RecitationSource, Voice } from '@core/types';
import { useEngine } from './engine';
import './listening.css';

export interface PlayerProps {
  poem: Poem;
  visible: boolean;
  voiceOpen: boolean;
  /** Present when the voice opens from the player's caret (the readerHeart flag is off). */
  onToggleVoice?: () => void;
  onCloseVoice: () => void;
  onPlayback: () => void;
}

export function Player({ poem, visible, voiceOpen, onToggleVoice, onCloseVoice, onPlayback }: PlayerProps) {
  useEngine(poem);
  const pb = usePlayback();
  const prefs = usePrefs().data;
  const ownsPlayback = pb.poemId === poem.id;
  const status = ownsPlayback ? pb.status : 'idle';
  const voice = status === 'idle' ? (prefs?.voice ?? DEFAULT_VOICE) : pb.voice;
  const loading = status === 'loading';
  const label = loading ? 'Loading' : status === 'error' ? 'Try again' : status === 'playing' ? 'Pause' :
    status === 'finished' ? 'Replay' : status === 'idle' ? 'Play' : 'Resume';
  const wordCount = words(poem.lines[pb.line]?.ar ?? '').length;
  const progress = status === 'finished' ? 100 : Math.min(100,
    (pb.line + (pb.word < 0 ? 0 : Math.min(1, (pb.word + 1) / Math.max(1, wordCount)))) / Math.max(1, poem.lines.length) * 100);
  const icon = loading ? <span className="player__loading" aria-hidden /> :
    status === 'error' || status === 'finished' ? <Retry /> : status === 'playing' ? <Pause /> : <Play />;

  return (
    <>
      {voiceOpen && visible && <div className="reciter-scrim" onClick={onCloseVoice} aria-hidden />}
      <nav aria-label="Now playing" className="player" hidden={!visible}>
        {/* With the readerHeart flag, Voice opens from the mark's menu and Play stands alone, mirroring the heart. */}
        {onToggleVoice && (
          <button type="button" className="player__voice" aria-label={`Voice, ${voice}`} aria-haspopup="dialog" aria-expanded={voiceOpen} onClick={onToggleVoice}>
            <span className="player__caret" aria-hidden />
          </button>
        )}
        <button type="button" className="player__pp" aria-label={label} onClick={onPlayback}>
          {!loading && status !== 'idle' && <span className="player__ring" role="progressbar" aria-label="Recitation progress"
            aria-valuenow={Math.round(progress)} style={{ '--recitation-progress': `${progress}%` } as CSSProperties} />}
          {icon}
        </button>
        {status !== 'idle' && <span className="player__status" role="status">
          {loading ? 'Preparing audio…' : status === 'finished' ? 'Recitation finished' : `LINE ${pb.line + 1} OF ${poem.lines.length}`}
        </span>}
        {voiceOpen && visible && <VoicePicker voice={voice} onClose={onCloseVoice} />}
      </nav>
      {visible && ownsPlayback && <PlaybackNotices />}
    </>
  );
}

function VoicePicker({ voice, onClose }: { voice: string; onClose: () => void }) {
  const [all, setAll] = useState(false);
  const popover = useRef<HTMLElement>(null);
  useDismissable(onClose, { scrollLock: false });
  useEffect(() => { popover.current?.focus({ preventScroll: true }); }, []);
  const pb = usePlayback();
  const setPrefs = useSetPrefs();
  const source = usePrefs().data?.recitationSource ?? 'auto';
  const pick = (v: Voice) => {
    if (v.name !== voice) {
      try { localStorage.setItem('mock.prevVoice', voice); } catch { /* storage unavailable */ }
      pb.send({ type: 'SWITCH_VOICE', voice: v.name });
      setPrefs.mutate({ voice: v.name });
    }
    onClose();
  };
  const group = (title: string, ar: string, list: Voice[]) => (
    <div role="radiogroup" aria-label={`${title} voices`}>
      <p className={`reciter-popover__group reciter-popover__group--${title.toLowerCase()}`}>{title} · <span lang="ar" className="ar">{ar}</span></p>
      {(all ? list : [list.find((v) => v.name === voice) ?? list[0]]).map((v) => (
        <button key={v.name} type="button" role="radio" aria-checked={voice === v.name} className="reciter-choice" onClick={() => pick(v)}>
          <span className="reciter-choice__name">{v.name}</span>
          <span className="reciter-radio" aria-hidden />
          <span className="reciter-choice__desc">{v.descriptor}</span>
          {pb.failedVoice === v.name && <span className="reciter-choice__desc">Not available</span>}
        </button>
      ))}
    </div>
  );
  return (
    <section ref={popover} tabIndex={-1} className="reciter-popover" role="dialog" aria-label="Choose a voice">
      <div className="reciter-popover__body">
        <header className="reciter-popover__header"><h2>Reciter</h2><span lang="ar" className="t-title-ar">القارئ</span></header>
        <p className="t-note">{pb.status === 'playing' ? 'Changing reciter or source restarts this line.' :
          pb.status === 'paused' ? 'Changes apply when you resume.' : pb.status === 'finished' ? 'Changes apply when you replay.' : 'Choose who reads the poem.'}</p>
        <div className="reciter-pair">{group('Female', 'نسائي', FEMALE_VOICES)}{group('Male', 'رجالي', MALE_VOICES)}</div>
        <button type="button" className="reciter-all" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? 'Show two voices' : 'All voices'}<Chevron size={14} />
        </button>
        <div className="reciter-source">
          <span className="t-eyebrow">SOURCE</span>
          <Segmented label="Recitation source" value={source} onChange={(s: RecitationSource) => setPrefs.mutate({ recitationSource: s })}
            options={[{ value: 'auto', label: 'AUTO' }, { value: 'live', label: 'LIVE' }, { value: 'rest', label: 'REST' }]} />
        </div>
      </div>
    </section>
  );
}

function PlaybackNotices() {
  const pb = usePlayback();
  if (pb.failedVoice) return <Toast alert action="OK" onAction={() => pb.send({ type: 'RESUME' })}>{pb.failedVoice} isn’t available now. Still reciting in {pb.voice}.</Toast>;
  if (pb.status === 'stalled') return <Toast alert action="RESUME" onAction={() => pb.send({ type: 'RESUME' })}>The recitation stopped. Resume from line {pb.line + 1}.</Toast>;
  return null;
}

export function useDefaultVoice() {
  return usePrefs().data?.voice ?? DEFAULT_VOICE;
}
