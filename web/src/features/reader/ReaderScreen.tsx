// Area 2 · Reading (2.1–2.18) and the reader side of listening (3.7).
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { Link, useLocation, useSearch } from 'wouter';
import { useQueryClient } from '@tanstack/react-query';
import { api, NotFoundError } from '@core/api';
import { qk, useDoors, useExplanation, useGloss, useInvalidate, useKeeps, usePoem, usePrefs, useSetPrefs } from '@core/hooks';
import { ReadingLens, ReadingPreview } from '@components/reading';
import { useResolvedPage } from '@components/pagePreference';
import { transliterate } from '@core/logic/transliterate';
import { glossTranslation, glossTransliteration } from '@core/logic/gloss';
import { words } from '@core/logic/arabic';
import { nextFold, type FoldState } from '@core/logic/scroll';
import { RESTORE_AT, lineReached, shouldRecord } from '@core/logic/continueReading';
import type { Gloss, Poem } from '@core/types';
import { readJSON, writeJSON } from '@core/storage';
import { Dismiss, FullAreaError, MarginNote, Segmented, Sheet, Skeleton, Slider, Switch, WalkthroughHint } from '@ds/primitives';
import { TAB_ROOTS, endProgrammaticScroll, isProgrammaticScroll, markProgrammaticScroll, readerOwner, restoreScroll, useGoBack } from '@components/navigation';
import { forgetListening, forgetUnless, readReaderScroll, recallListening, rememberListening, saveReaderScroll } from '@components/listenMemory';
import { Back, Chevron, Close, Heart, Lamp, Mark, Pause, Play, Retry, Share, Spinner, Stop, Voice } from '@ds/icons';
import type { PlaybackStatus } from '@core/logic/playback';
import { DoorCard, Verse } from '@components/index';
import { rememberPlace, slotTab } from '@components/continueReading';
import { useOverlay } from '@components/overlays';
import { flag } from '@components/flags';
import { usePlayback } from '@components/playback';
import { logEvent } from '@components/devlog';
import { useReadAlongScroll } from './useReadAlongScroll';
import './reader.css';

/** Playback controls for the verified word recording. */
export interface WordStream { play(): void; stop(): void; onEnded(cb: () => void): void; onFail(cb: () => void): void }
export type SpeakWord = (word: string, voice: string, abort: AbortController, ctx: AudioContext) => Promise<WordStream>;

// The old Insights key recorded impressions. These keys only record opening an action.
const INSIGHTS_HINT_KEY = 'reader.insightsHintEngaged.v1';
const MARK_HINT_KEY = 'reader.markHintEngaged.v1';
const MARK_HINT_TEXT = 'Save, share, and more';
const engagedHints = new Set<string>();

function hasEngagedWithHint(key: string) {
  return engagedHints.has(key) || readJSON(key, false);
}

function rememberHintEngagement(key: string) {
  engagedHints.add(key);
  writeJSON(key, true);
}

export interface PlayerSlotProps {
  poem: Poem; visible: boolean; voiceOpen: boolean;
  onToggleVoice?: () => void; onCloseVoice: () => void; onPlayback: () => void;
}

type JourneyEndProps = { slug: string; step: number; atEnd: boolean };

/** True when this page load is a reload that landed on a poem: only then does the scroll position come back by itself. */
let reloadRestorable = typeof window !== 'undefined'
  && (performance.getEntriesByType?.('navigation')[0] as PerformanceNavigationTiming | undefined)?.type === 'reload'
  && /\/p\/[^/?#]+/.test(location.pathname + location.hash);

export function ReaderScreen({ id, Player, speakWord, defaultVoice, endNavigation, JourneyEnd }: {
  id: string; Player: ComponentType<PlayerSlotProps>; speakWord: SpeakWord; defaultVoice: string;
  /** `visible`: the tab bar is up; `raised`: the actions are open, so the bar rides over its scrim. */
  endNavigation: (visible: boolean, raised: boolean) => ReactNode;
  JourneyEnd: ComponentType<JourneyEndProps>;
}) {
  const poemQ = usePoem(id);
  const prefs = usePrefs().data;
  const [, nav] = useLocation();
  const goBack = useGoBack();
  const pb = usePlayback();
  const [sheet, setSheet] = useState<'none' | 'aa' | 'insights' | 'actions' | 'voice'>('none');
  const [initialInsightsTab, setInitialInsightsTab] = useState<InsightsTab>('meaning');
  const [insightsHint, setInsightsHint] = useState<'pending' | 'visible' | 'hidden'>(() => hasEngagedWithHint(INSIGHTS_HINT_KEY) ? 'hidden' : 'pending');
  const [markEngaged, setMarkEngaged] = useState(() => hasEngagedWithHint(MARK_HINT_KEY));
  const [markHintDismissed, setMarkHintDismissed] = useState(false);
  const markButton = useRef<HTMLButtonElement>(null);
  const dismissInsightsHint = useCallback(() => setInsightsHint('hidden'), []);
  const dismissMarkHint = useCallback(() => setMarkHintDismissed(true), []);
  const [gloss, setGloss] = useState<{ line: number; word: number } | null>(null);
  const [verseMenu, setVerseMenu] = useState<{ line: number; word?: number } | null>(null);
  const reader = useRef<HTMLDivElement>(null);
  const poemEnd = useRef<HTMLDivElement>(null);
  const [endInView, setEndInView] = useState(false);
  // Where the reader got to, tracked as they go so leaving the poem can record it without touching the DOM (Continue reading, #820).
  const place = useRef({ poemId: '', y: 0, line: 0, endSeen: false, listened: false, listenLine: 0, of: 0, slug: '' });
  // The tab this visit belongs to, read when the poem opens: by the time it is left, history already points elsewhere.
  const tab = useRef(slotTab(readerOwner()));
  useEffect(() => { tab.current = slotTab(readerOwner()); }, [id]);
  const [scrolled, setScrolled] = useState(false);
  // The dock folds into the mark on the way down and the tab bar goes with it; a deliberate scroll up brings both back.
  const [folded, setFolded] = useState(false);
  // The mark is the way out: tapping it brings the tab bar up, and it stays until the next scroll down.
  const [pinned, setPinned] = useState(false);
  // A deliberate scroll up during or after a recitation brings the dock back in place of the player.
  const [revealed, setRevealed] = useState(false);
  const [progress, setProgress] = useState(0);
  const overlayOpen = useOverlay((s) => s.overlay !== null);
  const open = useOverlay((s) => s.open);
  const showToast = useOverlay((s) => s.showToast);
  const keeps = useKeeps().data;
  const inv = useInvalidate();

  // A poem opens at its title, not at the scroll of the list it was tapped from; only a reload or Continue lands further down.
  useLayoutEffect(() => {
    if (reloadRestorable || isProgrammaticScroll() || window.scrollY === 0) return;
    window.scrollTo(0, 0); // before the scroll handler arms, so it is never read as the reader scrolling
  }, [id]);
  // The dock folds into the mark on the way down and the tab bar goes with it; a deliberate scroll up brings both back.
  // Scrolls the app makes itself (restoring a position, following the voice) never count.
  useEffect(() => {
    let fold: FoldState = { folded: false, lastY: window.scrollY, up: 0 };
    let down = 0;
    let saver: number | undefined;
    let measurer: number | undefined;
    let previousHeight = document.documentElement.scrollHeight;
    const on = () => {
      const height = document.documentElement.scrollHeight;
      const max = Math.max(0, height - window.innerHeight);
      const y = Math.min(max, Math.max(0, window.scrollY));
      const delta = y - fold.lastY;
      // Content that shrinks (loading cards, fonts) can pull the page up on its own; that is not the reader scrolling.
      const layoutAdjustment = height < previousHeight && delta < 0 && y >= max - 1 && Math.abs(delta) <= previousHeight - height;
      previousHeight = height;
      setScrolled(y > 80);
      place.current.y = y;
      // Which verse was reached is measured once the scroll settles, not on every frame (it reads layout).
      // It runs for the app's own scrolls too, so a Continue that restores the place and leaves again keeps its line.
      window.clearTimeout(measurer);
      measurer = window.setTimeout(() => {
        const tops = [...(reader.current?.querySelectorAll<HTMLElement>('.verse') ?? [])].map((v) => v.getBoundingClientRect().top);
        if (tops.length) place.current.line = lineReached(tops, window.innerHeight);
      }, 120);
      setProgress(max > 0 ? Math.round((y / max) * 100) : 0);
      if (isProgrammaticScroll() || layoutAdjustment) { fold = { ...fold, lastY: y, up: 0 }; down = 0; return; }
      if (y > 0 && delta !== 0) setInsightsHint('hidden');
      down = delta > 0 ? down + delta : 0;
      const wasFolded = fold.folded;
      fold = nextFold(fold, y);
      if (wasFolded && !fold.folded) setRevealed(true);
      setFolded(fold.folded);
      if (down >= 16) setPinned(false);
      window.clearTimeout(saver);
      saver = window.setTimeout(() => saveReaderScroll(id, window.scrollY), 120);
    };
    const hand = () => endProgrammaticScroll();
    on();
    window.addEventListener('scroll', on, { passive: true });
    window.addEventListener('wheel', hand, { passive: true });
    window.addEventListener('touchmove', hand, { passive: true });
    return () => {
      window.removeEventListener('scroll', on);
      window.removeEventListener('wheel', hand);
      window.removeEventListener('touchmove', hand);
      window.clearTimeout(saver);
    };
  }, [id, poemQ.data?.id]); // re-armed once the poem has rendered, so its first layout is not mistaken for a scroll adjustment
  useEffect(() => {
    const end = poemEnd.current;
    if (!end) return;
    // The tab bar is always in view once the end of the reading is above the controls.
    const observer = new IntersectionObserver(([entry]) => {
      setEndInView(entry.isIntersecting);
      // Reading to the end counts as reading it, so a short poem that never scrolls is still offered back (Continue reading, #820).
      if (entry.isIntersecting) place.current.endSeen = true;
    }, { rootMargin: '0px 0px -174px 0px' });
    observer.observe(end);
    return () => observer.disconnect();
  }, [poemQ.data]);
  // Leaving the poem stops the sound; where it stopped is remembered, so coming back shows it paused there.
  const poemKey = useRef<string>();
  useEffect(() => {
    // Leaving a poem keeps the place so Journey, Explore and the Library can offer it back, finished or not (Continue reading, #820).
    // Writing is idempotent, so the page closing and the unmount never fight; values come from refs, not the DOM.
    const save = () => {
      const s = usePlayback.getState();
      const p = place.current;
      const hasRecited = Boolean(p.poemId && s.poemId === p.poemId && s.status !== 'idle');
      const live = hasRecited && s.status !== 'finished';
      const listened = p.listened || hasRecited;
      const listenLine = hasRecited ? s.line : p.listenLine;
      if (p.poemId && p.of > 0 && shouldRecord({ y: p.y, listened, endSeen: p.endSeen })) {
        // Reading to the end reaches the last line, even when its verse never rises above the 60 % mark.
        const reached = p.endSeen ? p.of - 1 : p.line;
        rememberPlace(tab.current, { poemId: p.poemId, slug: p.slug, line: (live ? listenLine : Math.max(reached, listened ? listenLine : 0)) + 1, of: p.of, y: Math.round(p.y), at: Date.now() });
      }
    };
    const onHide = () => { if (document.visibilityState === 'hidden') save(); };
    window.addEventListener('pagehide', save);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      window.removeEventListener('pagehide', save);
      document.removeEventListener('visibilitychange', onHide);
      const s = usePlayback.getState();
      if (s.poemId && s.poemId === poemKey.current && s.status !== 'idle' && s.status !== 'finished') rememberListening({ poemId: s.poemId, line: s.line, voice: s.voice });
      save();
      s.send({ type: 'STOP' });
      place.current = { poemId: '', y: 0, line: 0, endSeen: false, listened: false, listenLine: 0, of: 0, slug: '' };
    };
  }, [id]);

  const poemId = poemQ.data?.id;
  const lineCount = poemQ.data?.lines.length ?? 0;
  poemKey.current = poemId;
  // What leaving needs to know, kept in a ref (effects, so a change of poem is recorded before the next one is noted).
  useEffect(() => {
    if (!poemId) return;
    Object.assign(place.current, { poemId, of: lineCount, slug: poemQ.data?.slug ?? '' });
  }, [poemId, lineCount, poemQ.data?.slug]);
  // Listening to this poem counts as having started it; the line being recited is where it stopped.
  useEffect(() => {
    if (poemId && pb.poemId === poemId && pb.status !== 'idle') Object.assign(place.current, { listened: true, listenLine: pb.line });
  }, [poemId, pb.poemId, pb.status, pb.line]);
  // Coming back to a poem you were listening to: the player is there, paused at that line (Resume plays on).
  useEffect(() => {
    if (!poemId) return;
    forgetUnless(poemId);
    const m = recallListening(poemId);
    const s = usePlayback.getState();
    if (m && s.status === 'idle') s.send({ type: 'RESTORE', poemId, lineCount, voice: m.voice, line: m.line });
  }, [poemId, lineCount]);
  // The memory is spent once the listener picks the recitation up again, or it ends.
  useEffect(() => {
    if (pb.poemId === poemId && poemId && !pb.restored && (pb.status === 'idle' || pb.status === 'loading' || pb.status === 'playing' || pb.status === 'finished')) forgetListening();
  }, [pb.poemId, pb.status, pb.restored, poemId]);
  // A reload lands where the poem was left.
  useEffect(() => {
    if (!poemId || !reloadRestorable) return;
    reloadRestorable = false;
    const y = readReaderScroll(id);
    if (y > 0) restoreScroll(y);
  }, [poemId, id]);
  // Continue from another device: its scroll position means nothing here, so the verse reached goes back to where it was read,
  // halfway down the screen; leaving again without scrolling saves the same line.
  useEffect(() => {
    const line = (history.state as { line?: number } | null)?.line;
    if (!poemId || !line || line < 2) return;
    const verse = reader.current?.querySelectorAll<HTMLElement>('.verse')[line - 1];
    if (!verse) return;
    markProgrammaticScroll();
    window.scrollTo(0, Math.max(0, window.scrollY + verse.getBoundingClientRect().top - window.innerHeight * RESTORE_AT));
    history.replaceState({ ...history.state, line: undefined }, ''); // spent: a reload restores by scroll
  }, [poemId, id]);
  const actionsOpen = sheet === 'actions';
  useReadAlongScroll(reader, !actionsOpen && poemId && pb.poemId === poemId && pb.status === 'playing' ? pb.line : null);
  const ownsPlayback = Boolean(poemId && pb.poemId === poemId);
  const listening = ownsPlayback && pb.status !== 'idle' && pb.status !== 'finished';
  const lineOnly = useLineOnly(listening, pb.line, pb.word, pb.hasTimings);
  const voiceOpen = sheet === 'voice';
  const atEnd = progress > 0 && endInView;
  const showEndNavigation = !folded || pinned || atEnd || actionsOpen;
  const finished = ownsPlayback && pb.status === 'finished';
  const showMark = folded || actionsOpen || voiceOpen || ((listening || finished) && !revealed);
  const controlsClear = Boolean(poemId && sheet === 'none' && !gloss && verseMenu === null && !overlayOpen);
  const canShowInsightsHint = controlsClear && !scrolled && !showMark;
  const markHintEligible = folded;
  const markHint = controlsClear && markHintEligible && !markEngaged && !markHintDismissed
    ? { text: MARK_HINT_TEXT, onDismiss: dismissMarkHint }
    : undefined;

  useEffect(() => {
    if (!markHintEligible) setMarkHintDismissed(false);
  }, [markHintEligible]);

  useEffect(() => {
    if (!canShowInsightsHint) {
      if (insightsHint === 'visible') setInsightsHint('hidden');
      return;
    }
    if (insightsHint !== 'pending') return;

    let timer: number | undefined;
    const schedule = () => {
      window.clearTimeout(timer);
      if (document.hidden) return;
      timer = window.setTimeout(() => {
        if (window.scrollY > 0) return;
        setInsightsHint(hasEngagedWithHint(INSIGHTS_HINT_KEY) ? 'hidden' : 'visible');
      }, 560);
    };
    schedule();
    document.addEventListener('visibilitychange', schedule);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', schedule);
    };
  }, [canShowInsightsHint, insightsHint]);
  const openedPoem = useRef<string>();
  useEffect(() => {
    if (!poemId || poemId === openedPoem.current) return;
    openedPoem.current = poemId;
    logEvent({ kind: 'event', source: 'app', label: 'Reader', text: `Opened poem ${poemId}` });
  }, [poemId]);

  if (poemQ.isLoading) return <PoemLoading />;
  if (poemQ.error || !poemQ.data) {
    const notFound = poemQ.error instanceof NotFoundError || (poemQ.error as { status?: number })?.status === 404;
    return notFound ? (
      <div className="screen"><button className="icon-btn" style={{ margin: '48px 12px 0' }} aria-label="Back" onClick={() => goBack('/explore')}><Back /></button>
        <FullAreaError title="This link leads nowhere" body="The poem may have moved, or the link was cut short. Explore has the rest." action="Go to Explore" onAction={() => nav('/explore', { replace: true })} /></div>
    ) : (
      <div className="screen"><FullAreaError title="A poem didn’t open" body="Check your connection, then try again." action="Try again" onAction={() => poemQ.refetch()} /></div>
    );
  }
  const poem = poemQ.data;
  const marks = prefs?.vowelMarks ?? true;
  const under = prefs?.under ?? 'english';
  const openMarkActions = () => {
    if (!markEngaged) {
      rememberHintEngagement(MARK_HINT_KEY);
      setMarkEngaged(true);
    }
    setPinned(true);
    setSheet('actions');
  };

  const startListening = (fromLine = 0) => {
    setRevealed(false);
    pb.send({ type: 'PLAY', poemId: poem.id, lineCount: poem.lines.length, voice: ownsPlayback ? pb.voice : defaultVoice, fromLine });
  };
  const onWord = (line: number, word: number) => {
    if (listening) return setVerseMenu({ line, word });
    if (prefs?.tapWord !== false) {
      logEvent({ kind: 'user', source: 'app', label: 'Gloss', text: `Tapped word ${word + 1} on line ${line + 1}` });
      setGloss({ line, word });
    }
  };
  const kept = keeps?.includes(poem.id) ?? false;
  const unkeep = async () => {
    await api.keeps.unkeep([poem.id]);
    await inv(qk.keeps, qk.lists);
    showToast({ text: 'Removed from your diwan', undo: async () => { await api.keeps.keep(poem.id); inv(qk.keeps, qk.lists); } });
  };
  const openInsights = (tab: InsightsTab = 'meaning') => {
    rememberHintEngagement(INSIGHTS_HINT_KEY);
    dismissInsightsHint();
    logEvent({ kind: 'user', source: 'app', label: 'Insights', text: `Tapped Insights for poem ${poem.id}` });
    setInitialInsightsTab(tab);
    setSheet('insights');
  };
  const closeControls = () => setSheet('none');
  const backgroundInert = actionsOpen ? { inert: '' } : {};
  const actions = {
    listen: () => {
      if (!listening) return startListening();
      if (pb.status === 'loading') return pb.send({ type: 'STOP' }); // the spinner cancels
      if (pb.status === 'error') return startListening(pb.line);
      pb.send(pb.status === 'playing' ? { type: 'PAUSE' } : { type: 'RESUME' });
    },
    insights: () => openInsights(),
    keep: () => (kept ? unkeep() : open({ type: 'keep', poemId: poem.id })),
    share: () => open({ type: 'share', poemId: poem.id }),
    aa: () => setSheet('aa'),
  };
  // The reciter now opens from the mark, so the menu names the voice the player would use.
  const heart = flag('readerHeart');
  const voiceName = ownsPlayback && pb.status !== 'idle' ? pb.voice : (prefs?.voice ?? defaultVoice);

  return (
    <div ref={reader} className={`screen reader${heart ? ' reader--heart' : ''}${showEndNavigation ? ' reader--end-navigation' : ''}${actionsOpen ? ' reader--actions-open' : ''}${voiceOpen ? ' reader--voice-open' : ''}`} data-testid="reader">
      <ReaderBackdrop />
      <header className="reader__top" {...backgroundInert}>
        <button className="icon-btn reader__back" aria-label="Back" onClick={() => goBack(TAB_ROOTS[readerOwner()])}><Back /></button>
        <Mark size={28} colour="var(--c-accent-line)" />
        <span className="hdr__spacer" />
      </header>
      <section className="reader__title" {...backgroundInert}>
        <h1 lang="ar" dir="rtl" className="reader__title-ar">{poem.titleAr}</h1>
        <p className="reader__title-en">{poem.titleEn.toUpperCase()}</p>
        <Link href={`/poet/${poem.poetSlug}`} className="reader__poet"><span lang="ar" className="ar" style={{ fontSize: 17 }}>{poem.poetAr}</span> · {poem.poetEn}</Link>
      </section>
      <main className="reader__verses" {...backgroundInert}>
        {poem.lines.map((l, i) => (
          <Verse key={i} line={l} index={i} showMarks={marks} under={under} translit={under === 'sounds' ? transliterate(l.ar) : undefined}
            active={listening ? pb.line === i : undefined} wordAt={listening ? (i === pb.line ? pb.word : i < pb.line ? Infinity : -2) : undefined} lineOnly={i === pb.line && lineOnly}
            dimmed={listening && i !== pb.line} selectedWord={gloss?.line === i ? gloss.word : verseMenu?.line === i ? verseMenu.word : undefined} onWord={(w) => onWord(i, w)} onLine={listening ? () => setVerseMenu({ line: i }) : undefined} />
        ))}
        {listening && pb.status === 'error' && <MarginNote message="The recitation won’t load." onRetry={() => startListening(pb.line)} />}
      </main>
      <div ref={poemEnd} {...backgroundInert}>
        <EndOfPoem poem={poem} JourneyEnd={JourneyEnd} onInsights={openInsights} />
      </div>
      {endNavigation(showEndNavigation, actionsOpen || voiceOpen)}

      <Player poem={poem} visible={showMark} voiceOpen={voiceOpen} onPlayback={actions.listen} onCloseVoice={closeControls}
        onToggleVoice={heart ? undefined : () => setSheet(voiceOpen ? 'none' : 'voice')} />
      {/* readerHeart: the heart mirrors Play, coming out of the mark whenever the player is up (2.2). */}
      {heart && showMark && (
        <button type="button" className={`reader__heart${kept ? ' reader__heart--kept' : ''}`} aria-label={kept ? 'Kept. Tap to remove' : 'Keep'}
          aria-pressed={kept} onClick={actions.keep}><Heart size={22} filled={kept} /></button>
      )}
      {showMark ? (
        <div className="reader__fold">
          <button ref={markButton} className="reader__mark" aria-label={actionsOpen ? 'Close actions' : 'Actions'}
            aria-expanded={actionsOpen} aria-controls={actionsOpen ? 'reader-actions' : undefined}
            onClick={actionsOpen ? closeControls : openMarkActions}><Mark size={34} colour="var(--c-accent)" /></button>
          {markHint && <WalkthroughHint anchor={markButton} onAction={openMarkActions} onDismiss={markHint.onDismiss}>{markHint.text}</WalkthroughHint>}
          <span className="reader__progress" aria-hidden><span style={{ width: `${progress}%` }} /></span>
        </div>
      ) : (
        <Dock {...actions} kept={kept} status={ownsPlayback ? pb.status : 'idle'} hintVisible={canShowInsightsHint && insightsHint === 'visible'} onDismissHint={dismissInsightsHint} />
      )}

      {actionsOpen && <UnfoldingDock {...actions} kept={kept} heart={heart} voiceName={voiceName} voice={() => setSheet('voice')} onClose={closeControls} />}
      {sheet === 'aa' && <AaSheet onClose={() => setSheet('none')} />}
      {sheet === 'insights' && <InsightsSheet poem={poem} initialTab={initialInsightsTab} onClose={() => setSheet('none')} />}
      {gloss && <GlossSheet poem={poem} at={gloss} speakWord={speakWord} onClose={() => setGloss(null)} />}
      {verseMenu !== null && (
        <Sheet label="This verse" onClose={() => setVerseMenu(null)}>
          <p lang="ar" dir="rtl" className="ar" style={{ margin: 0, fontSize: 22, textAlign: 'right' }}>{poem.lines[verseMenu.line].ar}</p>
          <button className="btn btn--primary btn--block" onClick={() => { pb.send({ type: 'SEEK_LINE', line: verseMenu.line }); setVerseMenu(null); }}>Play from here</button>
          <button className="btn btn--block" onClick={() => { setGloss({ line: verseMenu.line, word: verseMenu.word ?? 0 }); setVerseMenu(null); }}>Meaning</button>
        </Sheet>
      )}
    </div>
  );
}

/** The faint eight-point lattice behind the title, fading out down the page. */
function ReaderBackdrop() {
  return (
    <svg aria-hidden className="reader__backdrop" width="100%" height="420">
      <defs>
        <pattern id="reader-lattice" width="64" height="64" patternUnits="userSpaceOnUse">
          <g fill="none" stroke="var(--c-lattice)" strokeWidth="1">
            <rect x="16" y="16" width="32" height="32" />
            <rect x="16" y="16" width="32" height="32" transform="rotate(45 32 32)" />
          </g>
        </pattern>
        <linearGradient id="reader-fade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff" /><stop offset="1" stopColor="#fff" stopOpacity="0" /></linearGradient>
        <mask id="reader-mask"><rect width="100%" height="420" fill="url(#reader-fade)" /></mask>
      </defs>
      <rect width="100%" height="420" fill="url(#reader-lattice)" mask="url(#reader-mask)" />
    </svg>
  );
}

type Actions = { listen: () => void; insights: () => void; keep: () => void; share: () => void; aa: () => void; kept: boolean };

/** The dock's first button follows the recitation, so the dock can stand in for the player after a scroll up. */
const DOCK_LISTEN: Record<PlaybackStatus, [string, ReactNode]> = {
  idle: ['LISTEN', <Play size={14} />], finished: ['REPLAY', <Retry size={14} />], playing: ['PAUSE', <Pause size={14} />],
  paused: ['RESUME', <Play size={14} />], stalled: ['RESUME', <Play size={14} />], loading: ['LOADING', <Spinner size={14} />],
  error: ['TRY AGAIN', <Retry size={14} />],
};

function Dock({ listen, insights, keep, share, kept, status, hintVisible, onDismissHint }: Actions & {
  status: PlaybackStatus; hintVisible: boolean; onDismissHint: () => void;
}) {
  const [listenLabel, listenIcon] = DOCK_LISTEN[status];
  const insightsButton = useRef<HTMLButtonElement>(null);
  return (
    <nav aria-label="Poem actions" className="dock">
      <button className="dock__btn" onClick={listen}>{listenIcon} {listenLabel}</button>
      <div className="dock__insights">
        <button ref={insightsButton} className="dock__btn" onClick={insights} aria-haspopup="dialog"><Lamp size={18} /> INSIGHTS</button>
        {hintVisible && (
          <WalkthroughHint anchor={insightsButton} onAction={insights} onDismiss={onDismissHint}>
            See what the poem means and learn about who wrote it.
          </WalkthroughHint>
        )}
      </div>
      <button className={`dock__btn${kept ? ' dock__btn--kept' : ''}`} aria-label={kept ? 'Kept. Tap to remove' : 'Keep'} onClick={keep}><Heart filled={kept} /></button>
      <button className="dock__btn" aria-label="Share" onClick={share}><Share /></button>
    </nav>
  );
}

/** The mark's menu. With readerHeart, Keep has its own heart beside the mark and Voice moves here from the player's caret. */
function UnfoldingDock({ insights, keep, share, aa, kept, voice, voiceName, heart, onClose }: Omit<Actions, 'listen'> & {
  voice: () => void; voiceName: string; heart: boolean; onClose: () => void;
}) {
  const items: { label: string; name?: string; icon: ReactNode; action: () => void }[] = heart ? [
    { label: 'Insights', icon: <Lamp />, action: insights },
    { label: 'Voice', name: `Voice, ${voiceName}`, icon: <Voice />, action: voice },
    { label: 'Share', icon: <Share />, action: share },
    { label: 'Style', icon: <span className="reader-actions__aa" aria-hidden>Aa</span>, action: aa },
  ] : [
    { label: 'Insights', icon: <Lamp />, action: insights },
    { label: 'Keep', name: kept ? 'Kept. Tap to remove' : 'Keep', icon: <Heart filled={kept} />, action: keep },
    { label: 'Share', icon: <Share />, action: share },
    { label: 'Text', icon: <span className="reader-actions__aa" aria-hidden>Aa</span>, action: aa },
  ];
  return (
    <>
      <Dismiss onClose={onClose} scrollLock />
      <div className="reader-actions-scrim" aria-hidden onClick={onClose} />
      <div className="reader-actions" id="reader-actions" role="group" aria-label="Poem actions">
        {items.map(({ label, name, icon, action }) => (
          <button key={label} type="button" aria-label={name} onClick={() => { onClose(); action(); }}>
            {icon}<span>{label}</span>
          </button>
        ))}
      </div>
    </>
  );
}

/** 2.4 Aa: what sits under the Arabic, Arabic font, size, vowel marks, page. */
/**
 * Reading settings. In the Aa sheet (2.4) "under the Arabic" leads; on the
 * Appearance page (12.2) a live preview leads and "under the Arabic" lives on
 * Translation and sounds instead.
 */
export function AppearanceControls({ preview }: { preview?: boolean }) {
  const p = usePrefs().data;
  const set = useSetPrefs();
  const pageColour = useResolvedPage(p);
  if (!p) return <Skeleton />;
  const fonts = [
    { value: 'amiri' as const, label: <><span lang="ar" style={{ fontFamily: 'var(--font-amiri)', fontSize: 22, lineHeight: 1 }}>ليلى</span><span>AMIRI</span></> },
    { value: 'naskh' as const, label: <><span lang="ar" style={{ fontFamily: 'var(--font-naskh)', fontSize: 19, lineHeight: 1 }}>ليلى</span><span>NASKH</span></> },
    { value: 'scheherazade' as const, label: <><span lang="ar" style={{ fontFamily: 'var(--font-scheherazade)', fontSize: 24, lineHeight: 1 }}>ليلى</span><span>SCHEHERAZADE</span></> },
  ];
  const SIZES = ['SMALL', 'MEDIUM', 'LARGE', 'LARGER', 'LARGEST'];
  const under = (
    <>
      <p className="t-eyebrow">SHOW UNDER THE ARABIC</p>
      <ReadingPreview under={p.under} vowelMarks={p.vowelMarks} compact />
      <ReadingLens label="Show under the Arabic" value={p.under} onChange={(under) => set.mutate({ under })} />
    </>
  );
  const font = <><p className="t-eyebrow">ARABIC FONT</p><Segmented label="Arabic font" tall value={p.font} onChange={(font) => set.mutate({ font })} options={fonts} /></>;
  const marks = (
    <div className="card row between" style={{ padding: '12px 14px', gap: 14 }}>
      <div><p className="group-row__title">Vowel marks <span lang="ar" className="ar" style={{ color: 'var(--c-accent)' }}>· تشكيل</span></p><p className="group-row__sub">For learners; turn off when fluent</p></div>
      <Switch label="Vowel marks" on={p.vowelMarks} onChange={(vowelMarks) => set.mutate({ vowelMarks })} />
    </div>
  );
  const size = (
    <>
      <div className="row between"><p className="t-eyebrow">TEXT SIZE</p><span className="t-eyebrow t-eyebrow--accent">{SIZES[p.textSize - 1]}</span></div>
      <div className="size-row">
        <span lang="ar" aria-hidden className="size-row__small">ع</span>
        <Slider label="Text size" min={1} max={5} value={p.textSize} valueText={SIZES[p.textSize - 1]} onChange={(v) => set.mutate({ textSize: v as 1 | 2 | 3 | 4 | 5 })} />
        <span lang="ar" aria-hidden className="size-row__large">ع</span>
      </div>
    </>
  );
  const page = (
    <>
      <p className="t-eyebrow">PAGE</p>
      <div role="radiogroup" aria-label="Page" className="page-tiles">
        {([['night', 'ليل', 'NIGHT'], ['parchment', 'رَقّ', 'PARCHMENT'], ['indigo', 'نيل', 'INDIGO']] as const).map(([v, ar, en]) => (
          <button key={v} role="radio" aria-checked={pageColour === v} className={`page-tile page-tile--${v}`} onClick={() => set.mutate({ page: v, autoPage: false })}>
            <span lang="ar" className="page-tile__ar">{ar}</span><span className="page-tile__en">{en}</span>
          </button>
        ))}
      </div>
    </>
  );
  if (preview) {
    return (
      <div className="stack gap-12">
        <div className="card" style={{ padding: '12px 18px', textAlign: 'right', background: 'var(--c-bg)' }}>
          <p lang="ar" dir="rtl" style={{ margin: 0, fontFamily: 'var(--reading-font)', fontSize: 22, lineHeight: 1.7 }}>{p.vowelMarks ? 'أَمُرُّ عَلى الدِيارِ دِيارِ لَيلى' : 'أمر على الديار ديار ليلى'}</p>
          <p style={{ margin: 0, fontFamily: 'var(--font-serif)', fontStyle: 'italic', fontSize: 16, color: 'var(--c-muted)' }}>I pass by the dwellings, Layla’s dwellings,</p>
        </div>
        {font}{page}{size}{marks}
      </div>
    );
  }
  return <div className="stack gap-12">{under}{font}{marks}{size}{page}</div>;
}

function AaSheet({ onClose }: { onClose: () => void }) {
  return (
    <Sheet label="Aa" onClose={onClose}>
      <div className="sheet__head"><span className="t-eyebrow t-eyebrow--accent" style={{ textTransform: 'none', fontFamily: 'var(--font-serif)', fontSize: 22, letterSpacing: 0 }}>Aa</span><button className="link-btn" onClick={onClose}>DONE</button></div>
      <AppearanceControls />
    </Sheet>
  );
}

type InsightsTab = 'meaning' | 'poet';

/** 2.5 Insights: a sheet over the poem with The meaning and The poet. */
function InsightsSheet({ poem, initialTab, onClose }: { poem: Poem; initialTab: InsightsTab; onClose: () => void }) {
  const [tab, setTab] = useState(initialTab);
  const ex = useExplanation(poem.id);
  return (
    <Sheet label="Insights" onClose={onClose} height={520}>
      <div className="sheet__head"><span className="t-eyebrow t-eyebrow--accent">INSIGHTS</span><button className="link-btn" onClick={onClose}>DONE</button></div>
      <Segmented label="Insights" value={tab} onChange={setTab} options={[{ value: 'meaning', label: 'THE MEANING' }, { value: 'poet', label: 'THE POET' }]} />
      {ex.isLoading && <Skeleton lines={5} width={['95%', '88%', '92%', '70%', '84%']} />}
      {ex.error && <MarginNote message="The guide’s notes didn’t load." onRetry={() => ex.refetch()} />}
      {ex.data && <p className="t-lede" style={{ fontSize: 19, lineHeight: 1.5 }}>{tab === 'meaning' ? ex.data.meaning : ex.data.poet || 'There’s no note about this poet yet.'}</p>}
    </Sheet>
  );
}

/** 2.6 Tap a word: the translation first, then root and meaning in this line, and the word spoken on its own. */
function GlossSheet({ poem, at, speakWord, onClose }: { poem: Poem; at: { line: number; word: number }; speakWord: SpeakWord; onClose: () => void }) {
  const g = useGloss(poem.id, at.line, at.word);
  const summary = g.data;
  const hasGrammar = summary?.root?.trim() || summary?.built?.trim() || summary?.partOfSpeech?.trim() || summary?.otherSenses?.trim();
  const needsDetails = Boolean(summary && (!summary.meaning?.trim() || !hasGrammar));
  const details = useGloss(poem.id, at.line, at.word, needsDetails, true);
  const meaning = summary?.meaning?.trim() || details.data?.meaning?.trim();
  const otherSenses = summary?.otherSenses?.trim() || details.data?.otherSenses?.trim();
  const root = summary?.root?.trim() || details.data?.root?.trim();
  const pb = usePlayback();
  const [hear, setHear] = useState<'idle' | 'loading' | 'playing' | 'failed'>('idle');
  const run = useRef<{ abort: AbortController; ctx: AudioContext | null; stream: WordStream | null } | null>(null);
  const stop = () => {
    const r = run.current;
    run.current = null;
    r?.stream?.stop();
    r?.abort.abort();
    void r?.ctx?.close().catch(() => undefined);
  };
  useEffect(() => stop, []);
  const tapped = words(poem.lines[at.line]?.ar ?? '')[at.word];
  const hearWord = () => {
    if (hear === 'loading' || hear === 'playing') { stop(); return setHear('idle'); }
    if (!tapped) return;
    // A recitation that is playing pauses (it does not resume by itself); one still loading is cancelled.
    if (pb.status === 'playing') pb.send({ type: 'PAUSE' });
    else if (pb.status === 'loading') pb.send({ type: 'STOP' });
    // The word gets its own audio context: pausing the recitation suspends the shared one.
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    let ctx: AudioContext | null = null;
    try { ctx = Ctor ? new Ctor() : null; void ctx?.resume().catch(() => undefined); } catch { ctx = null; } // inside the tap, for iOS
    const mine = { abort: new AbortController(), ctx, stream: null as WordStream | null };
    run.current = mine;
    setHear('loading');
    const failed = () => { if (run.current === mine) { stop(); setHear('failed'); } };
    if (!ctx) return failed();
    speakWord(tapped, pb.voice, mine.abort, ctx).then((s) => {
      if (run.current !== mine) return s.stop();
      mine.stream = s;
      s.onEnded(() => { if (run.current === mine) { stop(); setHear('idle'); } });
      s.onFail(failed);
      s.play();
      setHear('playing');
    }).catch(failed);
  };
  const hearLabel = hear === 'loading' ? 'Loading' : hear === 'playing' ? 'Stop' : 'Hear this word';
  const displayWord = g.data?.word || tapped || '';
  const translation = summary?.translation?.trim() || 'Meaning';
  const sounds = glossTransliteration(displayWord, summary?.translit?.trim() || details.data?.translit);
  return (
    <Sheet label="Word meaning" onClose={onClose}>
      <div className="gloss__top">
        <div className="gloss__word">
          <span lang="ar" dir="rtl" className={`ar gloss__ar${displayWord.length > 9 ? ' gloss__ar--long' : ''}`}>{displayWord}</span>
          {sounds && <span className="gloss__translit">{sounds}</span>}
        </div>
        <div className="gloss__actions">
          {tapped && (
            <button className="gloss__hear" aria-label={hearLabel} onClick={hearWord}>
              {hear === 'loading' ? <Spinner size={18} /> : hear === 'playing' ? <Stop size={16} /> : <Play size={16} />}
            </button>
          )}
          <button className="icon-btn icon-btn--muted" aria-label="Close" onClick={onClose}><Close size={18} /></button>
        </div>
      </div>
      {g.isLoading && <Skeleton lines={3} />}
      {g.error && !g.data && <MarginNote message="The meaning didn’t load." onRetry={() => g.refetch()} />}
      {hear === 'failed' && <p className="t-note" role="status">Couldn’t play that word.</p>}
      {summary && (
        <div className="gloss__body">
          <h2 className="gloss__translation">{translation}</h2>
          {meaning && <div className="gloss__copy"><span className="t-eyebrow">IN THIS LINE</span><p className="gloss__meaning">{meaning}</p></div>}
          {details.isLoading && <div role="status" aria-label="Loading word details"><Skeleton lines={2} /></div>}
          {needsDetails && details.isError && !details.data && <MarginNote message="The word details didn’t load." onRetry={() => details.refetch()} />}
          {root && <GlossRoot word={tapped || displayWord} root={root} g={{
            translation: summary.translation,
            translit: summary.translit,
            rootMeaning: summary.rootMeaning?.trim() || details.data?.rootMeaning,
            built: summary.built?.trim() || details.data?.built,
            partOfSpeech: summary.partOfSpeech?.trim() || details.data?.partOfSpeech,
            family: summary.family?.length ? summary.family : details.data?.family,
          }} />}
          {otherSenses && <div className="gloss__copy"><span className="t-eyebrow">OTHER SENSES</span><p className="gloss__meaning">{otherSenses}</p></div>}
        </div>
      )}
    </Sheet>
  );
}

function GlossRoot({ g, word, root }: { g: Gloss; word: string; root: string }) {
  const [open, setOpen] = useState(false);
  const letters = root.includes(' ') ? root.split(/\s+/) : [...root];
  // Distinct vowelled words can share all their consonants.
  const tileKey = (text: string) => text.normalize('NFC').replaceAll('ـ', '').trim();
  const seen = new Set([tileKey(word)]);
  const family = (g.family ?? []).filter(({ ar, en }) => {
    const key = tileKey(ar);
    if (!key || !en.trim() || seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, 2);
  const sep = g.built?.indexOf(': ') ?? -1;
  // This word's tile stays short: the sense after ": " in `built`, at most four words, else the translation.
  const sense = sep > 0 ? g.built!.slice(sep + 2) : '';
  const hereTile = sense ? sense.trim().replace(/^(the one who|one who|the|an?)\s+/i, '').split(/\s+/).slice(0, 4).join(' ') : glossTranslation(g);
  const tiles = [...family.map((f) => ({ ...f, here: false })), { ar: word, en: hereTile, here: true }];
  return (
    <div className="gloss__fold">
      <button className="gloss__foldbtn" aria-expanded={open} aria-controls="gloss-built" onClick={() => setOpen(!open)}>
        <span className="gloss__foldlabel">
          <span>Explore the Root</span>
          <span lang="ar" dir="rtl" className="ar gloss__rootmini">{letters.join(' ')}</span>
        </span>
        <Chevron size={16} style={{ transform: open ? 'rotate(-90deg)' : 'rotate(90deg)' }} />
      </button>
      {open && (
        <div id="gloss-built" className="gloss__open">
          <div className="gloss__root">
            <span className="t-eyebrow">THE ROOT{g.rootMeaning ? ` · ${g.rootMeaning.toUpperCase()}` : ''}</span>
            <div lang="ar" dir="rtl" className="gloss__letters">{letters.map((l, i) => <span key={i}>{l}</span>)}</div>
            <div className="gloss__tiles" style={{ gridTemplateColumns: `repeat(${tiles.length}, minmax(0, 1fr))` }}>
              {tiles.map((t) => (
                <div key={t.ar} className={`gloss__tile${t.here ? ' gloss__tile--here' : ''}`} data-here={t.here || undefined}>
                  <span lang="ar" className="ar gloss__tilear">{t.ar}</span>
                  <span className="gloss__tileen">{t.en}</span>
                </div>
              ))}
            </div>
            {(g.built || g.partOfSpeech) && (
              <p className="gloss__here">
                {g.built
                  ? sep > 0
                    ? <>Here with {g.built.slice(0, sep)}: <b>{g.built.slice(sep + 2)}</b></>
                    : <>Here: <b>{g.built}</b></>
                  : <>Here: <b>{g.partOfSpeech?.charAt(0).toLowerCase()}{g.partOfSpeech?.slice(1)}</b></>}
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** A poem counts as read once the reader passes its last line (V2.3). */
/** A recording that plays but gives the line no word (stored lineStarts only, or a Live transcript that never came) glows the whole active line.
 *  Known line-only recordings do so at once; otherwise a line that has had no word for a moment is taken to have none, so a word-timed line never flashes whole before its first word. */
const NO_WORD_GRACE_MS = 1200;
function useLineOnly(listening: boolean, line: number, word: number, hasTimings: boolean) {
  const [waited, setWaited] = useState(false);
  const noWord = listening && word < 0;
  useEffect(() => {
    setWaited(false);
    if (!noWord) return;
    const t = window.setTimeout(() => setWaited(true), NO_WORD_GRACE_MS);
    return () => window.clearTimeout(t);
  }, [noWord, line]);
  return noWord && (!hasTimings || waited);
}

function useMarkReadAtEnd(poemId: string, onEnd?: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  const endRef = useRef(onEnd);
  endRef.current = onEnd;
  const qc = useQueryClient();
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let done = false;
    const io = new IntersectionObserver((entries) => {
      if (done || !entries.some((e) => e.isIntersecting)) return;
      done = true;
      endRef.current?.();
      api.library.markRead(poemId).then(() => Promise.all([qc.invalidateQueries({ queryKey: ['reads'] }), qc.invalidateQueries({ queryKey: ['last-read'] })])).catch(() => {});
    });
    io.observe(el);
    return () => io.disconnect();
  }, [poemId, qc]);
  return ref;
}

const afterwordActions = [
  { tab: 'meaning', en: 'Meaning of the poem', ar: 'معنى القصيدة' },
  { tab: 'poet', en: 'About the poet', ar: 'عن الشاعر' },
] as const;

function EndOfPoem({ poem, JourneyEnd, onInsights }: {
  poem: Poem; JourneyEnd: ComponentType<JourneyEndProps>; onInsights: (tab: InsightsTab) => void;
}) {
  const [atEnd, setAtEnd] = useState(false);
  const readRef = useMarkReadAtEnd(poem.id, () => setAtEnd(true));
  const params = new URLSearchParams(useSearch());
  const slug = params.get('journey');
  const step = Number(params.get('step'));

  const journeySlug = slug && Number.isInteger(step) && step > 0 ? slug : null;
  const sentinel = <div ref={readRef} data-testid="read-sentinel" />;

  return (
    <>
      {journeySlug ? (
        <section className="end" aria-label="End of poem">
          {sentinel}
          <p className="end__mark">END · <span lang="ar" className="ar" style={{ fontSize: 14, letterSpacing: 0 }}>تمّت</span></p>
        </section>
      ) : sentinel}
      <section className="afterword" aria-label="Poem insights">
        {afterwordActions.map(({ tab, en, ar }) => (
          <button key={tab} type="button" className="afterword__action" aria-haspopup="dialog" onClick={(event) => {
            // Safari leaves focus on the page after tapping a button. The sheet uses focus to find its opener.
            event.currentTarget.focus({ preventScroll: true });
            onInsights(tab);
          }}>
            <span>{en}</span>
            <span lang="ar" dir="rtl" className="afterword__arabic">{ar}</span>
            <Chevron />
          </button>
        ))}
      </section>
      {journeySlug ? <JourneyEnd key={`${journeySlug}/${step}`} slug={journeySlug} step={step} atEnd={atEnd} /> : null}
      {!journeySlug || poem.fullPoemId ? <GuideDoors poem={poem} /> : null}
    </>
  );
}

/** 2.17 Every other poem, Tonight's included (2.18), ends with the guide's three doors (V3, replacing V1's Next poem). */
function GuideDoors({ poem }: { poem: Poem }) {
  const d = useDoors(poem.id);
  return (
    <section className="end end--doors" aria-label="Where the guide would take you next">
      <div className="end__rule" aria-hidden><span /><Mark size={22} colour="var(--c-accent-line)" /><span /></div>
      <p className="end__mark">WHERE THE GUIDE WOULD TAKE YOU NEXT</p>
      {d.error ? <MarginNote message="The guide’s doors didn’t open." onRetry={() => d.refetch()} />
        : d.data ? d.data.map((door) => <DoorCard key={door.poem.id} door={door} />)
        : <div className="end__doors-wait"><Skeleton lines={3} /></div>}
    </section>
  );
}

function PoemLoading() {
  return (
    <div className="screen reader" aria-busy="true">
      <div style={{ padding: '120px 28px 0' }} className="stack gap-16">
        <span className="skel" style={{ width: '60%', height: 34, alignSelf: 'flex-end' }} />
        <span className="skel" style={{ width: '40%', alignSelf: 'flex-end' }} />
        <div style={{ height: 24 }} />
        <Skeleton lines={8} width={['92%', '70%', '86%', '64%', '90%', '72%', '84%', '60%']} />
      </div>
    </div>
  );
}

export const useReaderTitle = (poem?: Poem) => useMemo(() => (poem ? `${poem.titleEn} · ${poem.poetEn}` : ''), [poem]);
