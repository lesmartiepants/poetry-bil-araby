import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { Chevron, Close, Compass, Heart, Mark, Play } from '@ds/icons';
import { Pattern, type PatternName, type Tone } from '@ds/Pattern';
import { ContinueStripTitles, FeelingChipLabel } from '@components/index';
import { MainTabs } from '@components/mainTabs';
import './tour.css';

type Card = 5 | 6 | 7;
type Icon = typeof Compass;
type Beat = { name: string; duration: number; row: number; word?: number; nodes?: number };
type TourProps = { card: Card; onNext: () => void; onBack: () => void; onSkip: () => void };

const Listen: Icon = ({ size = 18 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden><path d="M4 10v4m4-7v10m4-13v16m4-13v10m4-7v4" /></svg>;
const Read: Icon = ({ size = 18 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M3 6h7m-7 4h5m-5 4h7m-7 4h5m6 0 3.5-12L21 18m-5.7-4H20" /></svg>;
const Understand: Icon = ({ size = 18 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden><path d="M4 5h11v8H9l-4 3v-3H4zm13 4h3v11l-4-3h-3v-2" /></svg>;
const Moon: Icon = ({ size = 18 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden><path d="M18 15.5A7.5 7.5 0 0 1 8.5 6 7.5 7.5 0 1 0 19 15z" /></svg>;
const Diwan: Icon = ({ size = 18 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden><path d="M12 6.5C10 5 7 4 5 5v13c2-1 5-1 7 1 2-2 5-2 7-1V5c-2-1-5 0-7 1.5V19" /></svg>;
const Resume: Icon = ({ size = 18 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M4 6h10M4 10h8m-8 4h6m5-1 5 3.5-5 3.5z" /></svg>;
const Journeys: Icon = ({ size = 18 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden><path d="M5 17l7-9 7 4" strokeDasharray="2 3" /><circle cx="5" cy="17" r="2" /><circle cx="12" cy="8" r="2" /><circle cx="19" cy="12" r="2" /></svg>;
const Collections: Icon = ({ size = 18 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden><path d="M5 5h13v14H5zm-2 2v14h13m-9-19h13v14" /></svg>;

const cards = {
  5: {
    title: 'Hear it, read it, understand it.',
    arabic: 'القصيدة',
    rows: [
      { label: 'Listen', arabic: 'استمع', icon: Listen, description: 'Your reciter reads aloud, word by word.' },
      { label: 'Read', arabic: 'اقرأ', icon: Read, description: 'Arabic, English and sounds, as you set them.' },
      { label: 'Understand', arabic: 'افهم', icon: Understand, description: 'The word, the poem, the poet: go as deep as you like.' },
    ],
  },
  6: {
    title: 'Let the guide show you the way.',
    arabic: 'مختارات',
    rows: [
      { label: 'Tonight’s poem', arabic: 'قصيدة الليلة', icon: Moon, description: 'One a night, the same for everyone.' },
      { label: 'Journeys', arabic: 'رحلات', icon: Journeys, description: 'A path of poems, read one step at a time.' },
      { label: 'Collections', arabic: 'مجموعات', icon: Collections, description: 'Shelves the guide has gathered by hand.' },
    ],
  },
  7: {
    title: 'Wander, keep, come back.',
    arabic: 'طريقك',
    rows: [
      { label: 'Explore', arabic: 'استكشف', icon: Compass, description: 'Browse by era, place and feeling.' },
      { label: 'Your diwan', arabic: 'ديوانك', icon: Diwan, description: 'Everything you keep, follow and save.' },
      { label: 'Continue', arabic: 'تابع', icon: Resume, description: 'Pick up any poem at the line you left.' },
    ],
  },
};

const verse = [
  { words: ['أَمُرُّ', 'عَلى', 'الدِيارِ', 'دِيارِ', 'لَيلى'], english: 'I pass by the dwellings, Layla’s dwellings,' },
  { words: ['وَما', 'حُبُّ', 'الدِيارِ', 'شَغَفنَ', 'قَلبي'], english: 'It is not love of the dwellings that took my heart' },
];
const wordCount = verse.reduce((total, line) => total + line.words.length, 0);

const timelines: Record<Card, Beat[]> = {
  5: [
    { name: 'ready', duration: 400, row: 0 },
    { name: 'listen-tap', duration: 320, row: 0 },
    ...Array.from({ length: wordCount }, (_, word) => ({ name: 'listen', duration: 330, row: 0, word })),
    { name: 'listen-end', duration: 300, row: 0, word: wordCount },
    { name: 'read', duration: 1650, row: 1 },
    { name: 'word-tap', duration: 320, row: 2 },
    { name: 'word', duration: 2100, row: 2 },
    { name: 'poem', duration: 2450, row: 2 },
    { name: 'poet', duration: 2450, row: 2 },
    { name: 'close', duration: 500, row: 2 },
  ],
  6: [
    { name: 'tonight', duration: 2450, row: 0 },
    { name: 'journey', duration: 650, row: 1, nodes: 0 },
    { name: 'journey', duration: 650, row: 1, nodes: 1 },
    { name: 'journey', duration: 650, row: 1, nodes: 2 },
    { name: 'journey', duration: 900, row: 1, nodes: 3 },
    { name: 'stack', duration: 450, row: 2 },
    { name: 'fan', duration: 2100, row: 2 },
  ],
  7: [
    { name: 'explore', duration: 2450, row: 0 },
    { name: 'diwan', duration: 600, row: 1 },
    { name: 'heart', duration: 1900, row: 1 },
    { name: 'resume', duration: 700, row: 2 },
    { name: 'strip', duration: 2100, row: 2 },
  ],
};

const motionQuery = '(prefers-reduced-motion: reduce)';
const stills = {
  5: ['listen-end', 'read', 'word'],
  6: ['tonight', 'journey', 'fan'],
  7: ['explore', 'heart', 'strip'],
};

function rowBeat(card: Card, row: number, reducedMotion: boolean) {
  return timelines[card].findIndex((item) => item.row === row && (!reducedMotion ||
    (item.name === stills[card][row] && (item.name !== 'journey' || item.nodes === 3))));
}

function TourCard({ card, onNext, onBack }: Omit<TourProps, 'onSkip'>) {
  const [playback, setPlayback] = useState({ index: 0 });
  const [reducedMotion, setReducedMotion] = useState(() => window.matchMedia(motionQuery).matches);
  const timeline = timelines[card];
  const beat = timeline[playback.index];
  const arch = useRef<HTMLDivElement>(null);
  const pointer = useRef<{ id: number; x: number; y: number }>();
  const { title, arabic, rows } = cards[card];

  useEffect(() => {
    const media = window.matchMedia(motionQuery);
    const reset = () => {
      setReducedMotion(media.matches);
      if (media.matches) setPlayback((current) => ({ index: rowBeat(card, timeline[current.index].row, true) }));
    };
    media.addEventListener('change', reset);
    return () => media.removeEventListener('change', reset);
  }, [card, timeline]);

  useEffect(() => {
    if (reducedMotion) return;
    const next = (playback.index + 1) % timeline.length;
    const timer = window.setTimeout(() => setPlayback({ index: next }), beat.duration);
    return () => window.clearTimeout(timer);
  }, [beat, playback, reducedMotion, timeline]);

  const selectRow = (row: number) => {
    const reduced = window.matchMedia(motionQuery).matches;
    setReducedMotion(reduced);
    setPlayback({ index: rowBeat(card, row, reduced) });
  };

  useLayoutEffect(() => {
    const frame = arch.current!;
    const stage = frame.querySelector<HTMLElement>('.welcome-tour__stage')!;
    const tour = frame.parentElement!;
    const surrounding = Array.from(tour.children).filter((child) => child !== frame);
    const viewport = window.visualViewport;
    const fit = () => {
      const top = frame.getBoundingClientRect().top + window.scrollY;
      const reserved = surrounding.reduce((height, child) => {
        // The footer's auto margin is flexible space, so only count the footer itself.
        const gap = child.classList.contains('welcome-tour__footer') ? 0 : parseFloat(getComputedStyle(child).marginTop);
        return height + child.getBoundingClientRect().height + gap;
      }, 0);
      const bottom = parseFloat(getComputedStyle(tour.parentElement!).paddingBottom);
      const available = (viewport?.height ?? innerHeight) - top - reserved - bottom;
      frame.style.setProperty('--tour-height', `${Math.max(130, Math.min(318, Math.floor(available)))}px`);
      frame.style.setProperty('--tour-scale', String(Math.min(1, frame.clientHeight / stage.offsetHeight)));
    };
    const observer = new ResizeObserver(fit);
    surrounding.forEach((child) => observer.observe(child));
    window.addEventListener('resize', fit);
    viewport?.addEventListener('resize', fit);
    fit();
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', fit);
      viewport?.removeEventListener('resize', fit);
    };
  }, []);

  const startSwipe = (event: PointerEvent<HTMLDivElement>) => {
    if (!event.isPrimary || event.button !== 0) return;
    pointer.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const endSwipe = (event: PointerEvent<HTMLDivElement>) => {
    const start = pointer.current;
    if (!start || start.id !== event.pointerId) return;
    pointer.current = undefined;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (Math.abs(dx) < 44 || Math.abs(dx) < Math.abs(dy) * 1.3) return;
    if (dx < 0) onNext();
    else onBack();
  };

  return (
    <section className="welcome-tour" aria-label={`Tour ${card - 4} of 3`} data-tour-card={card}>
      <div className="welcome-tour__arch" ref={arch} data-beat={beat.name} aria-hidden="true" onPointerDown={startSwipe}
        onPointerUp={endSwipe} onPointerCancel={() => { pointer.current = undefined; }}
        onLostPointerCapture={() => { pointer.current = undefined; }}>
        <div className="welcome-tour__stage">
          {card === 5 && <PoemScene beat={beat} />}
          {card === 6 && <ChosenScenes beat={beat} />}
          {card === 7 && <AroundScenes beat={beat} />}
        </div>
      </div>
      <div className="welcome-tour__heading">
        <p lang="ar" dir="rtl">{arabic}</p>
        <h1 tabIndex={-1}>{title}</h1>
      </div>
      <ul className="welcome-tour__rows">
        {rows.map(({ label, arabic, icon: Icon, description }, index) => (
          <li key={label} data-active={beat.row === index}>
            <button type="button" className="welcome-tour__row" aria-label={`Preview ${label}`}
              aria-pressed={beat.row === index} onClick={() => selectRow(index)}>
              <span className="welcome-tour__icon"><Icon size={18} /></span>
              <span><span>{label} <span lang="ar" dir="rtl">{arabic}</span></span><small>{description}</small></span>
            </button>
          </li>
        ))}
      </ul>
      <div className="welcome-tour__footer">
        <div className="welcome-tour__pager" aria-hidden="true">
          {[5, 6, 7].map((step) => <span key={step} data-active={card === step} />)}
        </div>
        <button type="button" className="btn btn--primary btn--block" onClick={onNext}>{card === 7 ? 'Continue' : 'Next'}</button>
      </div>
    </section>
  );
}

/** The shell owns Back and Skip buttons. The arch offers the same neighboring steps by swipe. */
export function Tour({ card, onNext, onBack }: TourProps) {
  return <TourCard key={card} card={card} onNext={onNext} onBack={onBack} />;
}

function PoemScene({ beat }: { beat: Beat }) {
  const panel = beat.name === 'close' ? 'poet' : beat.name;
  const understood = ['word', 'poem', 'poet'].includes(beat.name);
  const activeWord = beat.word ?? -1;

  return (
    <>
      <div className="welcome-tour__poem-title">
        <b lang="ar" dir="rtl">أمرُّ على الديار</b><small>I pass by the dwellings · Majnun</small>
      </div>
      <div className="welcome-tour__verse" data-translation={beat.row > 0}>
        {verse.map((line, lineIndex) => (
          <div key={line.english}>
            <div className="welcome-tour__arabic-verse" lang="ar" dir="rtl">
              {line.words.map((word, wordIndex) => {
                const index = wordIndex + (lineIndex ? verse[0].words.length : 0);
                return (
                  <span key={word} data-word-state={index === activeWord ? 'current' : index < activeWord ? 'read' : undefined}
                    data-gloss-word={lineIndex === 1 && wordIndex === 3}>{word}{' '}</span>
                );
              })}
            </div>
            <div className="welcome-tour__translation"><span>{line.english}</span></div>
          </div>
        ))}
      </div>
      <div className="welcome-tour__listen" data-hidden={understood}><Play size={12} /> Listen</div>
      <div className="welcome-tour__understand" data-open={understood}>
        <div className="welcome-tour__understand-labels">
          {['word', 'poem', 'poet'].map((label) => <span key={label} data-active={panel === label}>{label}</span>)}
        </div>
        <div className="welcome-tour__detail" key={panel} data-panel={panel}>
          {panel === 'word' && <>
            <div className="welcome-tour__word"><span lang="ar" dir="rtl">شَغَفنَ</span><i>shaghafna</i></div>
            <div className="welcome-tour__root"><span lang="ar">ش</span><span lang="ar">غ</span><span lang="ar">ف</span> Root</div>
            <p>Reached the <i>shaghāf</i>, the thin lining around the heart. Love that gets under it.</p>
          </>}
          {panel === 'poem' && <>
            <span className="welcome-tour__eyebrow">Insights · <span lang="ar" dir="rtl">إضاءات</span></span>
            <p>Weeping at the abandoned camp was an old convention. Majnun makes it an obsession: he kisses the walls, not for the stones but for Layla.</p>
          </>}
          {panel === 'poet' && <>
            <span className="welcome-tour__eyebrow">The poet · <span lang="ar" dir="rtl">الشاعر</span></span>
            <div className="welcome-tour__poet"><b>Qays ibn al-Mulawwah</b><span lang="ar" dir="rtl">قيس بن الملوّح</span></div>
            <p>Called Majnun, “possessed”, for his love of Layla. Najd, 7th century. 9 poems in the Diwan.</p>
          </>}
        </div>
      </div>
    </>
  );
}

function Scene({ active, children }: { active: boolean; children: ReactNode }) {
  return <div className="welcome-tour__scene" data-active={active}>{children}</div>;
}

const pathNodes = [[20, 50], [60, 27.5], [100, 40], [140, 52.5], [180, 30], [223, 9], [270, 20]];
const covers: { title: string; arabic: string; count: number; pattern: PatternName; tone: Tone; position: string }[] = [
  { title: 'Women who wrote the canon', arabic: 'نساء كتبن الديوان', count: 12, pattern: 'starcross', tone: 'pom', position: 'left' },
  { title: 'Gibran to Darwish', arabic: 'من جبران إلى درويش', count: 9, pattern: 'mamluk', tone: 'cob', position: 'right' },
  { title: 'Simply beautiful', arabic: 'جميلة فحسب', count: 15, pattern: 'laceria', tone: 'ver', position: 'middle' },
];

function ChosenScenes({ beat }: { beat: Beat }) {
  const nodes = beat.nodes ?? 0;
  return (
    <>
      <Scene active={beat.row === 0}>
        <div className="welcome-tour__tonight">
          <span className="welcome-tour__eyebrow">Tonight’s poem · <span lang="ar" dir="rtl">قصيدة الليلة</span></span>
          <b lang="ar" dir="rtl">أراك عصيّ الدمع</b>
          <small>Abu Firas · 10th c.</small>
          <p lang="ar" dir="rtl">أَراكَ عَصِيَّ الدَمعِ شيمَتُكَ الصَبرُ</p>
          <i>I see you, hard of tears, patience your nature.</i>
          <p className="welcome-tour__reason">Written as a prisoner, about the tears he won’t let fall.</p>
        </div>
      </Scene>
      <Scene active={beat.row === 1}>
        <div className="welcome-tour__journey">
          <span lang="ar" dir="rtl">سبع سماوات</span>
          <b>Your first seven</b>
          <small>From the desert camp to the city</small>
          <svg width="290" height="70" viewBox="0 0 290 70">
            <path d="M20 50 Q60 10 100 40 T180 30 T270 20" fill="none" stroke="var(--c-border)" strokeDasharray="3 4" />
            {pathNodes.map(([x, y], index) => (
              <path key={x} data-filled={index < nodes} d={`M${x},${y - 7} L${x + 7},${y} L${x},${y + 7} L${x - 7},${y} Z`} />
            ))}
          </svg>
          <div className="welcome-tour__journey-progress"><span style={{ width: `${nodes / 7 * 100}%` }} /></div>
          <small>Heaven {nodes} of 7</small>
        </div>
      </Scene>
      <Scene active={beat.row === 2}>
        <div className="welcome-tour__covers" data-fanned={beat.name === 'fan'}>
          {covers.map(({ title, arabic, count, pattern, tone, position }) => (
            <div className="welcome-tour__cover" key={title} data-position={position}>
              <Pattern name={pattern} tone={tone} scale={0.7} scrim="fade" />
              <span lang="ar" dir="rtl">{arabic}</span><b>{title}</b><small>{count} poems</small>
            </div>
          ))}
        </div>
      </Scene>
    </>
  );
}

const eras = [
  { arabic: 'الجاهلية', title: 'Pre-Islamic', years: 'c. 500–622', colour: 'pre-islamic' },
  { arabic: 'الأموي', title: 'Umayyad', years: '661–750', colour: 'umayyad' },
  { arabic: 'العباسي', title: 'Abbasid', years: '750–1258', colour: 'abbasid' },
  { arabic: 'الأندلسي', title: 'Andalusian', years: '711–1492', colour: 'andalusian' },
  { arabic: 'الحديث', title: 'Modern', years: '1900–today', colour: 'modern' },
];
const feelings = [
  ['Nostalgia', 'حنين'], ['Amorous', 'غزل'], ['Contemplation', 'تأمّل'], ['Grief', 'رثاء'],
  ['Pride', 'فخر'], ['Wisdom', 'حكمة'], ['Praise', 'مدح'],
];
const kept = [
  { poet: 'Abu Firas', title: 'أراك عصيّ الدمع' },
  { poet: 'Majnun Layla', title: 'أمرُّ على الديار' },
];
function AroundScenes({ beat }: { beat: Beat }) {
  const tab = (['explore', 'library', 'journey'] as const)[beat.row];
  return (
    <>
      <Scene active={beat.row === 0}>
        <div className="welcome-tour__explore">
          <span className="welcome-tour__eyebrow">Explore · <span lang="ar" dir="rtl">استكشف</span></span>
          <div className="welcome-tour__eras">
            {[...eras, ...eras].map(({ arabic, title, years, colour }, index) => (
              <div key={index} style={{ backgroundColor: `var(--era-${colour})` }}>
                <span lang="ar" dir="rtl">{arabic}</span><b>{title}</b><small>{years}</small>
              </div>
            ))}
          </div>
          <div className="welcome-tour__feelings"><div>
            {[...feelings, ...feelings].map(([label, arabic], index) => (
              <span key={index} className="chip"><FeelingChipLabel english={label} arabic={arabic} /></span>
            ))}
          </div></div>
        </div>
      </Scene>
      <Scene active={beat.row === 1}>
        <div className="welcome-tour__diwan">
          <span className="welcome-tour__eyebrow">Your diwan · <span lang="ar" dir="rtl">ديوانك</span></span>
          {kept.map(({ poet, title }, index) => (
            <div className="welcome-tour__kept" key={poet}>
              <Heart filled size={15} data-stamped={index === 0 || beat.name === 'heart'} />
              <small>{poet}</small><b lang="ar" dir="rtl">{title}</b>
            </div>
          ))}
        </div>
      </Scene>
      <Scene active={beat.row === 2}>
        <div className="welcome-tour__resume-poem" lang="ar" dir="rtl">
          <b>أمرُّ على الديار</b>
          <div>أَمُرُّ عَلى الدِيارِ دِيارِ لَيلى<br />أُقَبِّلُ ذا الجِدارَ وَذا الجِدارا<br /><mark>وَما حُبُّ الدِيارِ شَغَفنَ قَلبي</mark></div>
        </div>
        <div className="welcome-tour__resume-strip" data-visible={beat.name === 'strip'}>
          <span className="welcome-tour__resume-mark"><Mark size={19} /></span>
          <div className="welcome-tour__resume-label">
            <ContinueStripTitles cue="Continue · Line 3 of 9" arabic="أمرُّ على الديار" english="I pass by the dwellings" />
          </div>
          <span className="welcome-tour__resume-close"><Close size={12} /></span>
          <span className="welcome-tour__resume-chevron"><Chevron size={13} /></span>
        </div>
      </Scene>
      <div className="welcome-tour__tabs" aria-hidden>
        <MainTabs selected={tab} />
      </div>
    </>
  );
}
