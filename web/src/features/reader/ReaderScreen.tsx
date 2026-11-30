// Area 2 · Reading (2.1–2.18) and the reader side of listening (3.7).
import { useEffect, useMemo, useRef, useState, type ComponentType, type HTMLAttributes, type ReactNode } from 'react';
import { Link, useLocation } from 'wouter';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, NotFoundError } from '@core/api';
import { qk, useDoors, useExplanation, useGloss, useInvalidate, useKeeps, usePoem, usePrefs, useSetPrefs } from '@core/hooks';
import { transliterate } from '@core/logic/transliterate';
import { glossTranslation } from '@core/logic/gloss';
import { words } from '@core/logic/arabic';
import { followTarget, initialFold, nextFold, shouldFollow, type FoldState } from '@core/logic/scroll';
import type { Gloss, Poem } from '@core/types';
import { DEFAULT_VOICE } from '@core/voices';
import { Dismiss, FullAreaError, MarginNote, Segmented, Sheet, Skeleton, Slider, Switch } from '@ds/primitives';
import { TAB_ROOTS, arrivedByTab, clearTabArrival, readerOwner, useGoBack } from '@components/navigation';
import { Back, Chevron, Close, Heart, Lamp, Mark, Pause, Play, Share, Spinner, Stop } from '@ds/icons';
import { DoorCard, Verse } from '@components/index';
import { useOverlay } from '@components/overlays';
import { usePlayback } from '@components/playback';
import { logEvent } from '@components/devlog';
import type { PlaybackStatus } from '@core/logic/playback';
import './reader.css';

/** Playback controls for the verified word recording. */
export interface WordStream { play(): void; stop(): void; onEnded(cb: () => void): void; onFail(cb: () => void): void }
export type SpeakWord = (word: string, voice: string, abort: AbortController, ctx: AudioContext) => Promise<WordStream>;

export interface PlayerSlotProps { poem: Poem; onMark: () => void; onRetry: () => void; devLongPress?: HTMLAttributes<HTMLElement> }

export function ReaderScreen({ id, Player, speakWord, defaultVoice, devLongPress, endNavigation }: {
  id: string; Player: ComponentType<PlayerSlotProps>; speakWord: SpeakWord; defaultVoice: string; devLongPress?: HTMLAttributes<HTMLElement>; endNavigation: (visible: boolean) => ReactNode;
}) {
  const poemQ = usePoem(id);
  const prefs = usePrefs().data;
  const [, nav] = useLocation();
  const goBack = useGoBack();
  const pb = usePlayback();
  const [sheet, setSheet] = useState<'none' | 'aa' | 'insights' | 'fan'>('none');
  const [gloss, setGloss] = useState<{ line: number; word: number } | null>(null);
  const [verseMenu, setVerseMenu] = useState<{ line: number; word?: number } | null>(null);
  const poemEnd = useRef<HTMLDivElement>(null);
  const [endInView, setEndInView] = useState(false);
  const [folded, setFolded] = useState(() => initialFold(typeof window === 'undefined' ? 0 : window.scrollY).folded);
  const [progress, setProgress] = useState(0);
  const open = useOverlay((s) => s.open);
  const showToast = useOverlay((s) => s.showToast);
  const keeps = useKeeps().data;
  const inv = useInvalidate();

  useEffect(() => {
    let fold: FoldState = initialFold(window.scrollY);
    const on = () => {
      fold = nextFold(fold, window.scrollY);
      setFolded(fold.folded);
      const max = document.documentElement.scrollHeight - window.innerHeight;
      setProgress(max > 0 ? Math.min(100, Math.round((window.scrollY / max) * 100)) : 0);
    };
    on();
    window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, []);
  useEffect(() => {
    const end = poemEnd.current;
    if (!end) return;
    // Reveal the tabs as the end of the reading comes into view above the controls.
    const observer = new IntersectionObserver(([entry]) => {
      setEndInView(entry.isIntersecting);
    }, { rootMargin: '0px 0px -174px 0px' });
    observer.observe(end);
    return () => observer.disconnect();
  }, [poemQ.data]);
  // Arriving by a tab (the tab remembered this poem), the tab bar stays until the reader touches the page.
  // Only real input counts: restoring scroll and following the voice scroll the page too.
  const [tabsFromSwitch, setTabsFromSwitch] = useState(arrivedByTab);
  useEffect(() => {
    if (!tabsFromSwitch) return;
    const done = () => { setTabsFromSwitch(false); clearTabArrival(); };
    const onPointer = (e: PointerEvent) => { if (!(e.target as Element | null)?.closest?.('[data-testid="tabbar"]')) done(); };
    addEventListener('wheel', done, { passive: true });
    addEventListener('touchmove', done, { passive: true });
    addEventListener('keydown', done);
    addEventListener('pointerdown', onPointer);
    return () => {
      removeEventListener('wheel', done);
      removeEventListener('touchmove', done);
      removeEventListener('keydown', done);
      removeEventListener('pointerdown', onPointer);
    };
  }, [tabsFromSwitch]);
  useEffect(() => () => pb.send({ type: 'STOP' }), [id]); // eslint-disable-line react-hooks/exhaustive-deps
  useFollowVoice(pb.poemId === poemQ.data?.id ? pb.status : 'idle', pb.line, sheet === 'none' && !gloss && verseMenu === null);

  const poemId = poemQ.data?.id;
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
  const listening = pb.poemId === poem.id && pb.status !== 'idle';
  const marks = prefs?.vowelMarks ?? true;
  const under = prefs?.under ?? 'english';
  const showEndNavigation = (progress > 0 && endInView) || tabsFromSwitch;

  const startListening = (fromLine = 0) => {
    pb.send({ type: 'PLAY', poemId: poem.id, lineCount: poem.lines.length, voice: pb.voice !== DEFAULT_VOICE ? pb.voice : defaultVoice, fromLine });
    setSheet('none');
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
  const actions = {
    listen: () => {
      if (!listening) return startListening();
      if (pb.status === 'loading') return pb.send({ type: 'STOP' }); // the spinner cancels
      if (pb.status === 'error') return startListening(pb.line);
      pb.send(pb.status === 'playing' ? { type: 'PAUSE' } : { type: 'RESUME' });
    },
    insights: () => {
      logEvent({ kind: 'user', source: 'app', label: 'Insights', text: `Tapped Insights for poem ${poem.id}` });
      setSheet('insights');
    },
    keep: () => (kept ? unkeep() : open({ type: 'keep', poemId: poem.id })),
    share: () => open({ type: 'share', poemId: poem.id }),
    aa: () => setSheet('aa'),
  };

  return (
    <div className={`screen reader${showEndNavigation ? ' reader--end-navigation' : ''}`} data-testid="reader">
      <ReaderBackdrop />
      <header className="reader__top">
        <button className="icon-btn" aria-label="Back" onClick={() => goBack(TAB_ROOTS[readerOwner()])}><Back /></button>
        <Mark size={28} colour="var(--c-accent-line)" />
        <span className="hdr__spacer" />
      </header>
      <section className="reader__title">
        <h1 lang="ar" dir="rtl" className="reader__title-ar">{poem.titleAr}</h1>
        <p className="reader__title-en">{poem.titleEn.toUpperCase()}</p>
        <Link href={`/poet/${poem.poetSlug}`} className="reader__poet"><span lang="ar" className="ar" style={{ fontSize: 17 }}>{poem.poetAr}</span> · {poem.poetEn}</Link>
      </section>
      <main className="reader__verses">
        {poem.lines.map((l, i) => (
          <Verse key={i} line={l} index={i} showMarks={marks} under={under} translit={under === 'sounds' ? transliterate(l.ar) : undefined}
            active={listening ? pb.line === i : undefined} wordAt={listening ? (i === pb.line ? pb.word : i < pb.line ? 99 : -2) : undefined}
            dimmed={listening && i !== pb.line} selectedWord={gloss?.line === i ? gloss.word : verseMenu?.line === i ? verseMenu.word : undefined} onWord={(w) => onWord(i, w)} onLine={listening ? () => setVerseMenu({ line: i }) : undefined} />
        ))}
        {listening && pb.status === 'error' && <MarginNote message="The recitation won’t load." onRetry={() => startListening(pb.line)} />}
      </main>
      <div ref={poemEnd}>
        <EndOfPoem poem={poem} />
      </div>
      {endNavigation(showEndNavigation)}

      {listening ? (
        <Player poem={poem} onMark={() => setSheet('fan')} onRetry={() => startListening(pb.line)} devLongPress={devLongPress} />
      ) : folded ? (
        <div className="reader__fold">
          <button className="reader__mark" aria-label="Actions" onClick={() => setSheet('fan')} {...devLongPress}><Mark size={34} colour="var(--c-accent)" /></button>
          <span className="reader__progress" aria-hidden><span style={{ width: `${progress}%` }} /></span>
        </div>
      ) : (
        <Dock {...actions} listening={false} kept={kept} devLongPress={devLongPress} />
      )}

      {sheet === 'fan' && <Fan {...actions} kept={kept} listening={listening && pb.status === 'playing'} loading={listening && pb.status === 'loading'} onClose={() => setSheet('none')} />}
      {sheet === 'aa' && <AaSheet onClose={() => setSheet('none')} />}
      {sheet === 'insights' && <InsightsSheet poem={poem} onClose={() => setSheet('none')} />}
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

type Actions = { listen: () => void; insights: () => void; keep: () => void; share: () => void; aa: () => void; listening: boolean; kept: boolean };

function Dock({ listen, insights, keep, share, kept, devLongPress }: Actions & { devLongPress?: HTMLAttributes<HTMLElement> }) {
  return (
    <nav aria-label="Poem actions" className="dock" {...devLongPress}>
      <button className="dock__btn" onClick={listen}><Play size={14} /> LISTEN</button>
      <button className="dock__btn dock__btn--main" onClick={insights}><Lamp size={18} /> INSIGHTS</button>
      <button className={`dock__btn${kept ? ' dock__btn--kept' : ''}`} aria-label={kept ? 'Kept. Tap to remove' : 'Keep'} onClick={keep}><Heart filled={kept} /></button>
      <button className="dock__btn" aria-label="Share" onClick={share}><Share /></button>
    </nav>
  );
}

// 2.3 The fan: five actions on an arc around the mark (positions from the frame).
const FAN = [
  { key: 'listen', x: 50, b: 62 }, { key: 'insights', x: 90, b: 135 }, { key: 'keep', x: 167, b: 164 },
  { key: 'share', x: 244, b: 135 }, { key: 'aa', x: 284, b: 62 },
] as const;

function Fan({ listen, insights, keep, share, aa, listening, loading, kept, onClose }: Actions & { loading: boolean; onClose: () => void }) {
  const fns = { listen, insights, keep, share, aa };
  const label = { listen: loading ? 'LOADING' : listening ? 'PAUSE' : 'LISTEN', insights: 'INSIGHTS', keep: 'KEEP', share: 'SHARE', aa: 'TEXT' };
  const icon = { listen: loading ? <Spinner size={20} /> : listening ? <Pause size={20} /> : <Play size={20} />, insights: <Lamp />, keep: <Heart filled={kept} />, share: <Share />, aa: <span style={{ fontFamily: 'var(--font-serif)', fontSize: 20 }}>Aa</span> };
  return (
    <>
      <Dismiss onClose={onClose} scrollLock />
      <div className="fan-scrim" onClick={onClose} />
      <div className="fan" role="menu" aria-label="Actions">
        {FAN.map((f) => (
          <div key={f.key} className="fan__item" style={{ left: f.x, bottom: f.b }}>
            <button role="menuitem" aria-label={label[f.key][0] + label[f.key].slice(1).toLowerCase()} className="fan__btn" onClick={() => { if (f.key !== 'listen' || loading) onClose(); fns[f.key](); }}>{icon[f.key]}</button>
            <span className="fan__label">{label[f.key]}</span>
          </div>
        ))}
        <button className="fan__close" aria-label="Close actions" onClick={onClose}><Mark size={34} colour="var(--c-accent)" /></button>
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
      <Segmented label="Show under the Arabic" value={p.under} onChange={(under) => set.mutate({ under })}
        options={[{ value: 'english', label: 'ENGLISH' }, { value: 'sounds', label: 'SOUNDS' }, { value: 'nothing', label: 'NOTHING' }]} />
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
          <button key={v} role="radio" aria-checked={p.page === v} className={`page-tile page-tile--${v}`} onClick={() => set.mutate({ page: v })}>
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
    <Sheet label="Reading settings" onClose={onClose}>
      <div className="sheet__head"><span className="t-eyebrow t-eyebrow--accent">READING</span><button className="link-btn" onClick={onClose}>DONE</button></div>
      <AppearanceControls />
    </Sheet>
  );
}

/** 2.5 Insights: a sheet over the poem with The meaning and The poet. */
function InsightsSheet({ poem, onClose }: { poem: Poem; onClose: () => void }) {
  const [tab, setTab] = useState<'meaning' | 'poet'>('meaning');
  const ex = useExplanation(poem.id);
  return (
    <Sheet label="Insights" onClose={onClose} height={520}>
      <div className="sheet__head"><span className="t-eyebrow t-eyebrow--accent">INSIGHTS</span><button className="link-btn" onClick={onClose}>DONE</button></div>
      <Segmented label="Insights" value={tab} onChange={setTab} options={[{ value: 'meaning', label: 'THE MEANING' }, { value: 'poet', label: 'THE POET' }]} />
      {ex.isLoading && <Skeleton lines={5} width={['95%', '88%', '92%', '70%', '84%']} />}
      {ex.error && <MarginNote message="The guide’s notes didn’t load." onRetry={() => ex.refetch()} />}
      {ex.data && <p className="t-lede" style={{ fontSize: 19, lineHeight: 1.5 }}>{tab === 'meaning' ? ex.data.meaning : ex.data.poet}</p>}
    </Sheet>
  );
}

/** 2.6 Tap a word: the translation first, then root and meaning in this line, and the word spoken on its own. */
function GlossSheet({ poem, at, speakWord, onClose }: { poem: Poem; at: { line: number; word: number }; speakWord: SpeakWord; onClose: () => void }) {
  const g = useGloss(poem.id, at.line, at.word);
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
  return (
    <Sheet label="Word meaning" onClose={onClose}>
      <div className="gloss__top">
        {g.data ? <span lang="ar" className={`ar gloss__ar${g.data.word.length > 9 ? ' gloss__ar--long' : ''}`}>{g.data.word}</span> : <span />}
        <div className="gloss__actions">
          {g.data && (
            <button className="gloss__hear" aria-label={hearLabel} onClick={hearWord}>
              {hear === 'loading' ? <Spinner size={18} /> : hear === 'playing' ? <Stop size={16} /> : <Play size={16} />}
            </button>
          )}
          <button className="icon-btn icon-btn--muted" aria-label="Close" onClick={onClose}><Close size={18} /></button>
        </div>
      </div>
      {g.isLoading && <Skeleton lines={3} />}
      {g.error && <MarginNote message="The meaning didn’t load." onRetry={() => g.refetch()} />}
      {g.data && (
        <div className="gloss__body">
          <div className="gloss__title">
            <h2 className="gloss__translation">{glossTranslation(g.data)}</h2>
            <span className="gloss__translit">{g.data.translit}</span>
          </div>
          {hear === 'failed' && <p className="t-note" role="status">Couldn’t play that word.</p>}
          <p className="gloss__meaning">{g.data.meaning}</p>
          <GlossBuilt g={g.data} />
        </div>
      )}
    </Sheet>
  );
}

/** The folded "How it's built" area: the root with its family, how this word is put together, and other senses. */
function GlossBuilt({ g }: { g: Gloss }) {
  const [open, setOpen] = useState(false);
  const letters = g.root.includes(' ') ? g.root.split(/\s+/).filter(Boolean) : [...g.root];
  const family = (g.family ?? []).slice(0, 2);
  const sep = g.built?.indexOf(': ') ?? -1;
  // This word's tile stays short: the sense after ": " in `built`, at most four words, else the translation.
  const sense = sep > 0 ? g.built!.slice(sep + 2) : '';
  const hereTile = sense ? sense.trim().replace(/^(the one who|one who|the|an?)\s+/i, '').split(/\s+/).slice(0, 4).join(' ') : glossTranslation(g);
  const tiles = family.length ? [...family.map((f) => ({ ...f, here: false })), { ar: g.word, en: hereTile, here: true }] : [];
  return (
    <div className="gloss__fold">
      <button className="gloss__foldbtn" aria-expanded={open} aria-controls="gloss-built" onClick={() => setOpen(!open)}>
        <span className="gloss__foldlabel">
          <span lang="ar" className="ar gloss__rootmini">{letters.join(' ')}</span>
          <span>How it’s built</span>
        </span>
        <Chevron size={16} style={{ transform: open ? 'rotate(-90deg)' : 'rotate(90deg)' }} />
      </button>
      {open && (
        <div id="gloss-built" className="gloss__open">
          <div className="gloss__root">
            <span className="t-eyebrow">THE ROOT{g.rootMeaning ? ` · ${g.rootMeaning.toUpperCase()}` : ''}</span>
            <div lang="ar" dir="rtl" className="gloss__letters">{letters.map((l, i) => <span key={i}>{l}</span>)}</div>
            {tiles.length > 0 && (
              <div className="gloss__tiles" style={{ gridTemplateColumns: `repeat(${tiles.length}, minmax(0, 1fr))` }}>
                {tiles.map((t, i) => (
                  <div key={i} className={`gloss__tile${t.here ? ' gloss__tile--here' : ''}`} data-here={t.here || undefined}>
                    <span lang="ar" className="ar gloss__tilear">{t.ar}</span>
                    <span className="gloss__tileen">{t.en}</span>
                  </div>
                ))}
              </div>
            )}
            <p className="gloss__here">
              {g.built
                ? sep > 0
                  ? <>Here with {g.built.slice(0, sep)}: <b>{g.built.slice(sep + 2)}</b></>
                  : <>Here: <b>{g.built}</b></>
                : g.partOfSpeech ? <>Here: <b>{g.partOfSpeech.charAt(0).toLowerCase() + g.partOfSpeech.slice(1)}</b></> : null}
            </p>
          </div>
          <div className="gloss__other">
            <span className="t-eyebrow">OTHER SENSES</span>
            <p className="t-small">{g.otherSenses}</p>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * While the voice is reading, keeps the active verse comfortably in view. A wheel, touch or key press by the
 * reader holds the page still for a few seconds; the next line change after that follows again.
 * Scrolls made here never count as the reader's (only wheel/touch/key events do).
 */
function useFollowVoice(status: PlaybackStatus, line: number, enabled: boolean) {
  const manualAt = useRef<number | null>(null);
  const followed = useRef(-1);
  const on = useRef(enabled);
  on.current = enabled;
  useEffect(() => {
    const mark = () => { manualAt.current = Date.now(); };
    const keys = (e: KeyboardEvent) => { if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(e.key)) mark(); };
    window.addEventListener('wheel', mark, { passive: true });
    window.addEventListener('touchmove', mark, { passive: true });
    window.addEventListener('keydown', keys);
    return () => { window.removeEventListener('wheel', mark); window.removeEventListener('touchmove', mark); window.removeEventListener('keydown', keys); };
  }, []);
  useEffect(() => {
    if (status === 'idle' || status === 'loading') followed.current = -1; // a fresh start follows from its first line
    if (status !== 'playing') return;
    if (followed.current === line) return;
    followed.current = line;
    if (!on.current || !shouldFollow(Date.now(), manualAt.current)) return;
    const el = document.querySelector<HTMLElement>(`[data-line="${line}"]`);
    if (!el) return;
    const r = el.getBoundingClientRect();
    const top = followTarget(r.top, r.bottom, window.innerHeight, window.scrollY);
    if (top === null) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top, behavior: reduce ? 'auto' : 'smooth' });
  }, [status, line]);
}

/** A poem counts as read once the reader passes its last line (V2.3). */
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

/** A poem opened from a journey step (?journey=slug&step=n) completes that step at its end. */
function useJourneyStep(atEnd: boolean) {
  const params = new URLSearchParams(location.search);
  const slug = params.get('journey');
  const step = Number(params.get('step')) || 0;
  const qc = useQueryClient();
  const j = useQuery({ queryKey: ['collection', slug], queryFn: () => api.collections.get(slug!), enabled: !!slug }).data;
  useEffect(() => {
    if (!atEnd || !slug || !step || !j) return;
    (async () => {
      const mine = (await api.collections.progress()).find((p) => p.slug === slug);
      if ((mine?.position ?? 0) >= step) return; // already past this step
      await api.collections.setProgress({ slug, position: step, saved: true, completedAt: step >= j.poemIds.length ? Date.now() : undefined });
      qc.invalidateQueries({ queryKey: ['progress'] });
    })().catch(() => {});
  }, [atEnd, slug, step, j, qc]);
  return slug && step ? { slug, step, label: j?.stepEn ?? 'Step' } : null;
}

function EndOfPoem({ poem }: { poem: Poem }) {
  const [atEnd, setAtEnd] = useState(false);
  const readRef = useMarkReadAtEnd(poem.id, () => setAtEnd(true));
  const journey = useJourneyStep(atEnd);
  const end = <p className="end__mark">END · <span lang="ar" className="ar" style={{ fontSize: 14, letterSpacing: 0 }}>تمّت</span></p>;
  // A journey step ends in step complete (9.7). Every other poem, Tonight's included (2.18), ends in the guide's doors (2.17).
  if (journey) {
    return (
      <>
        <section className="end" aria-label="End of poem">
          <div ref={readRef} data-testid="read-sentinel" />
          {end}
          <Link href={`/journey/${journey.slug}/done/${journey.step}`} className="btn btn--primary btn--block end__journey">{journey.label} {journey.step} complete</Link>
        </section>
        {poem.fullPoemId ? <GuideDoors poem={poem} /> : null}
      </>
    );
  }
  return <><div ref={readRef} data-testid="read-sentinel" /><GuideDoors poem={poem} /></>;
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
