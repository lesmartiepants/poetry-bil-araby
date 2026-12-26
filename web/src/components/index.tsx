// Poetry pieces used by two or more features.
import { useEffect } from 'react';
import { Link, useLocation } from 'wouter';
import { NotFoundError } from '@core/api';
import { usePoem } from '@core/hooks';
import type { Collection, Door, Line, PoemSummary, Poet } from '@core/types';
import { stripMarks, words } from '@core/logic/arabic';
import { wordState } from '@core/logic/readAlong';
import { Bookmark, Chevron, Close, Mark, Play } from '@ds/icons';
import { isPatternName, Pattern, type PatternName, type Tone } from '@ds/Pattern';
import { restoreBy } from '@core/logic/continueReading';
import { deviceOf, forgetPlace, slotTab, useContinueReading, type Slot } from './continueReading';
import { forgetListening } from './listenMemory';
import { restoreScroll, type TabKey } from './navigation';
import { useOverlay } from './overlays';

const ERA_INK: Record<string, string> = {
  'pre-islamic': '#4A1620', umayyad: '#2F6B5A', abbasid: '#22406E', andalusian: '#1E4A3E', modern: '#22406E', late: '#5C4C2A',
};

/** Ruq'ah initial on a parchment disc, rim and letter in the era colour. */
export function PoetAvatar({ initial, eraKey, size = 36 }: { initial: string; eraKey: string; size?: number }) {
  const ink = ERA_INK[eraKey] ?? '#4A1620';
  return (
    <span aria-hidden style={{
      flex: 'none', width: size, height: size, borderRadius: size / 2, background: '#EFE6D2', border: `${Math.max(2, size * 0.08)}px solid ${ink}`,
      display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: 'var(--font-ruqaa)', fontWeight: 700, fontSize: size * 0.56, color: ink, lineHeight: 1,
    }}><span lang="ar" className="poet-avatar__initial">{initial}</span></span>
  );
}

export function PoemRow({ poem, initial, href, badge }: { poem: PoemSummary; initial?: string; href?: string; badge?: string }) {
  return (
    <Link href={href ?? `/p/${poem.slug}`} className="list-row">
      <PoetAvatar initial={initial ?? stripMarks(poem.poetAr)[0] ?? 'ش'} eraKey={poem.eraKey} />
      <div className="list-row__main">
        <p className="list-row__title">{poem.titleEn}</p>
        <p className="list-row__sub">{poem.poetEn}{badge && <span style={{ marginLeft: 8, color: 'var(--c-accent)', fontSize: 10, letterSpacing: '0.14em' }}>{badge}</span>}</p>
      </div>
      <span lang="ar" className="list-row__ar">{poem.titleAr}</span>
    </Link>
  );
}

export function PoetRow({ poet, sub, href, inkAr }: { poet: Poet; sub?: string; href?: string; inkAr?: boolean }) {
  return (
    <Link href={href ?? `/poet/${poet.slug}`} className="list-row" style={{ padding: '10px 0' }}>
      <PoetAvatar initial={poet.initial} eraKey={poet.eraKey} size={40} />
      <div className="list-row__main">
        <p className="list-row__title">{poet.nameEn}</p>
        <p className="list-row__sub">{sub ?? `${poet.years} · ${poet.poemCount} poems`}</p>
      </div>
      <span lang="ar" className={inkAr ? 'list-row__ar list-row__ar--ink' : 'list-row__ar'} style={inkAr ? undefined : { fontFamily: 'var(--font-amiri)' }}>{poet.nameAr}</span>
    </Link>
  );
}

/** One verse line: Arabic words as tappable spans, then how it sounds (if chosen) and the English beneath. */
export function Verse({
  line, index, showMarks, under, translit, active, wordAt, lineOnly, onWord, onLine, dimmed, selectedWord,
}: {
  line: Line; index: number; showMarks: boolean; under: 'english' | 'sounds' | 'nothing'; translit?: string;
  active?: boolean; wordAt?: number; lineOnly?: boolean; onWord?: (word: number) => void; onLine?: () => void; dimmed?: boolean; selectedWord?: number;
}) {
  const text = showMarks ? line.ar : line.plain ?? stripMarks(line.ar);
  const ws = words(text);
  const stateOf = (w: number) => wordState(w, wordAt, !!active, !!lineOnly);
  return (
    <div className={`verse${active ? ' verse--active' : ''}${dimmed ? ' verse--dim' : ''}`} aria-current={active ? 'true' : undefined} data-line={index} onClick={onLine}>
      <p lang="ar" dir="rtl" className="verse__ar">
        {ws.map((w, i) => (
          <span key={i}>
            <span className={`word word--${stateOf(i)}${selectedWord === i ? ' word--selected' : ''}`} data-word={i} role={onWord ? 'button' : undefined} tabIndex={onWord ? 0 : undefined}
              onClick={onWord ? (e) => { e.stopPropagation(); onWord(i); } : undefined}>{w}</span>{i < ws.length - 1 ? ' ' : ''}
          </span>
        ))}
      </p>
      {under === 'sounds' && <p className="verse__en verse__en--sounds">{translit}</p>}
      {under !== 'nothing' && <p className="verse__en">{line.en}</p>}
    </div>
  );
}

export function ProgressBar({ done, of, label }: { done: number; of: number; label?: string }) {
  return (
    <div className="stack gap-8">
      <div className="row gap-4" role="progressbar" aria-valuemin={0} aria-valuemax={of} aria-valuenow={done} aria-label={label ?? 'Progress'}>
        {Array.from({ length: of }, (_, i) => (
          <span key={i} style={{ flex: 1, height: 3, borderRadius: 2, background: i < done ? 'var(--c-accent)' : 'var(--c-border-2)' }} />
        ))}
      </div>
      <span className="t-count">{done} of {of}</span>
    </div>
  );
}

// Panel art, as the canvas assigns it: each era has its pattern, a collection
// names its own (or gets one from its slug) and takes the tone of its colour.
const TONE: Record<string, Tone> = { '#4A1620': 'pom', '#22406E': 'cob', '#2F6B5A': 'ver', '#1E4A3E': 'ver', '#141A33': 'ind' };
const ERA_ART: Record<string, { name: PatternName; tone: Tone }> = {
  'pre-islamic': { name: 'sanaa', tone: 'pom' },
  umayyad: { name: 'ogee', tone: 'ver' },
  abbasid: { name: 'brickknot', tone: 'm' },
  andalusian: { name: 'laceria', tone: 'cob' },
  late: { name: 'sebka', tone: 'm' },
  modern: { name: 'seljuk', tone: 'ind' },
};
const CARD_PATTERNS: PatternName[] = ['laceria', 'seljuk', 'ogee', 'sebka', 'starcross', 'mamluk'];

export function eraArt(eraKey: string) {
  return ERA_ART[eraKey] ?? ERA_ART.abbasid;
}

// A poet's hero shows where they wrote (Arabia reuses Lacería), in the era's tone.
const REGION_PATTERN: Record<string, PatternName> = {
  Najd: 'laceria', Hijaz: 'laceria', Arabia: 'laceria', Iraq: 'brickknot', Levant: 'mamluk', Syria: 'mamluk',
  Andalusia: 'laceria', Maghreb: 'sebka', Egypt: 'starcross', Yemen: 'sanaa', Persia: 'haftrang', Anatolia: 'seljuk',
};
const ERA_TONE: Record<string, Tone> = { 'pre-islamic': 'pom', umayyad: 'ver', abbasid: 'cob', andalusian: 'ver', late: 'ind', modern: 'ind' };

export function poetArt(region: string | undefined, eraKey: string) {
  const name = region ? REGION_PATTERN[region] : undefined;
  return name ? { name, tone: ERA_TONE[eraKey] ?? 'pom' } : eraArt(eraKey);
}

export function collectionArt(c: Pick<Collection, 'slug' | 'colour' | 'pattern'>) {
  const hash = [...c.slug].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7);
  const name = isPatternName(c.pattern) ? c.pattern : CARD_PATTERNS[hash % CARD_PATTERNS.length];
  return { name, tone: TONE[c.colour] ?? 'ind' };
}

/** The wordmark: "poetry بالعربي" and the mark, centred in hub headers. */
export function BrandLogo() {
  return (
    <span className="brand" role="img" aria-label="poetry بالعربي">
      <span className="brand__en">poetry</span><span lang="ar" className="brand__ar">بالعربي</span>
      <span className="brand__mark"><Mark size={23} colour="var(--c-accent)" /></span>
    </span>
  );
}

/** A collection or journey as a pattern card; with `progress` it shows how far the reader is. */
export function CollectionCard({ c, href, progress, saved }: { c: Collection; href?: string; progress?: number; saved?: boolean }) {
  const art = collectionArt(c);
  const of = c.poemIds.length;
  return (
    <Link href={href ?? `/collection/${c.slug}`} className={`coll-card panel${progress !== undefined ? ' coll-card--progress' : ''}`} style={{ background: c.colour }}>
      <Pattern {...art} scale={progress !== undefined ? 0.7 : 0.8} scrim="fade" />
      {saved && <span className="coll-card__saved" aria-label="Saved"><Bookmark size={14} fill="currentColor" /></span>}
      <div>
        <p lang="ar" className="coll-card__ar">{c.titleAr}</p>
        <p className="coll-card__en">{c.titleEn}</p>
        {progress === undefined ? <p className="coll-card__count">{of} POEMS</p> : (
          <p className="coll-card__progress">
            <span className="coll-card__bar"><span style={{ width: `${of ? Math.round((progress / of) * 100) : 0}%` }} /></span>
            <span className="coll-card__count">{progress} OF {of}</span>
          </p>
        )}
      </div>
    </Link>
  );
}

/** A poem as a small card: its era's pattern over its titles (shelves, recent keeps). */
export function PoemTile({ poem, href, small }: { poem: PoemSummary; href?: string; small?: boolean }) {
  return (
    <Link href={href ?? `/p/${poem.slug}`} className={`poem-tile${small ? ' poem-tile--small' : ''}`}>
      <span className="poem-tile__art panel"><Pattern {...eraArt(poem.eraKey)} scale={0.55} /></span>
      <span className="poem-tile__text">
        <span lang="ar" dir="rtl" className="poem-tile__ar">{poem.titleAr}</span>
        <span className="poem-tile__en">{poem.titleEn}</span>
        <span className="poem-tile__poet">{poem.poetEn}</span>
      </span>
    </Link>
  );
}

/** A guide recommendation. The title names the destination and the connection explains the pick. */
export function DoorCard({ door, size = 'end' }: { door: Door; size?: 'end' | 'path' }) {
  const { poem, connection } = door;
  const title = poem.titleEn || poem.titleAr;
  const poet = poem.poetEn || poem.poetAr;
  return (
    <Link href={`/p/${poem.slug}`} className={`door-card door-card--${size}`}
      onClick={() => requestAnimationFrame(() => window.scrollTo(0, 0))}>
      <span className="door-card__art panel" aria-hidden><Pattern {...eraArt(poem.eraKey)} scale={0.45} /></span>
      <span className="door-card__text">
        <span className="door-card__title" lang={title === poem.titleAr ? 'ar' : undefined} dir="auto">{title}</span>
        {connection?.label && <span className="door-card__connection">{connection.label}</span>}
        <span className="door-card__poet" lang={poet === poem.poetAr ? 'ar' : undefined} dir="auto">{poet}</span>
      </span>
      <Chevron size={18} />
    </Link>
  );
}

export function RowLink({ href, title, sub }: { href: string; title: string; sub?: string }) {
  return (
    <Link href={href} className="group-row">
      <div className="group-row__main"><p className="group-row__title">{title}</p>{sub && <p className="group-row__sub">{sub}</p>}</div>
      <Chevron />
    </Link>
  );
}

/** The dock over a journey or collection: how far along, and the next step. */
export function PathDock({ label, pos, of, title, next }: { label: string; pos: number; of: number; title: string; next?: { href: string; label: string } }) {
  return (
    <div className="path-dock">
      <div className="path-dock__progress">
        <div className="path-dock__label"><span>{label}</span><span>{pos} OF {of}</span></div>
        <div className="path-dock__bar" role="progressbar" aria-label={`${title} progress`} aria-valuemin={0} aria-valuemax={of} aria-valuenow={pos}>
          {Array.from({ length: of }, (_, i) => <span key={i} className={i < pos ? 'is-read' : i === pos ? 'is-next' : ''} />)}
        </div>
      </div>
      {next ? <Link href={next.href} className="path-dock__go"><Play size={14} /> {next.label}</Link> : <span className="path-dock__go path-dock__go--done">COMPLETE</span>}
    </div>
  );
}

// ---- Continue reading (#820) ----------------------------------------------------------------------

/** A tab's saved place and its poem. Nothing until the poem has loaded; a poem that no longer exists clears the place. */
function useContinuePlace(owner: TabKey) {
  const tab = slotTab(owner);
  const place = useContinueReading(tab);
  const q = usePoem(place?.poemId ?? '');
  const gone = q.error instanceof NotFoundError || (q.error as { status?: number } | null)?.status === 404;
  useEffect(() => { if (place && gone) forgetPlace(tab); }, [place, gone, tab]);
  return place && q.data && !gone ? { place, poem: q.data } : null;
}

/** Opens the saved poem in the tab that is showing the offer, so that tab stays lit. */
function useResume(owner: TabKey) {
  const [, nav] = useLocation();
  return (place: Slot, fromStart: boolean) => {
    window.scrollTo(0, 0);
    if (fromStart) forgetListening();
    // The offer stays while the poem is open; leaving it saves the new place over it. Only × removes it.
    // Left on another device, the scroll position means nothing here: the reader goes to the verse instead.
    const byLine = !fromStart && restoreBy(place, deviceOf()) === 'line' && place.line > 1;
    nav(`/p/${place.slug}`, { state: { __nav: { owner }, ...(byLine ? { line: place.line } : {}) } });
    if (!fromStart && !byLine) restoreScroll(place.y);
  };
}

export function ContinueStripTitles({ cue, arabic, english }: { cue: string; arabic: string; english: string }) {
  return (
    <>
      <span className="continue-strip__eyebrow">{cue}</span>
      <span className="continue-strip__titles">
        <span lang="ar" dir="rtl" className="continue-strip__ar">{arabic}</span>
        <span className="continue-strip__en">{english}</span>
      </span>
    </>
  );
}

export function FeelingChipLabel({ english, arabic }: { english: string; arabic: string }) {
  return <>{english}<span lang="ar" className="ar">{arabic}</span></>;
}

/** The resume strip docked above the tab bar (9.11, 4.8, 8.16). `owner` is the tab whose screen it sits on. */
export function ContinueStrip({ owner }: { owner: TabKey }) {
  const found = useContinuePlace(owner);
  const overlayOpen = useOverlay((s) => s.overlay !== null);
  const resume = useResume(owner);
  if (!found) return null;
  const { place, poem } = found;
  const art = eraArt(poem.eraKey);
  const at = `line ${place.line} of ${place.of}`;
  return (
    <>
      <div className="continue-strip__room" aria-hidden />
      {!overlayOpen && (
        <section className="continue-strip" aria-label="Continue reading">
          <span className="continue-strip__disc panel" aria-hidden><Pattern {...art} scale={0.35} /></span>
          <button type="button" className="continue-strip__main" aria-label={`Continue reading ${poem.titleEn}, ${at}`} onClick={() => resume(place, false)}>
            <ContinueStripTitles cue={`CONTINUE · LINE ${place.line} OF ${place.of}`} arabic={poem.titleAr} english={poem.titleEn} />
          </button>
          <button type="button" className="continue-strip__x" aria-label="Dismiss" onClick={() => forgetPlace(slotTab(owner))}><Close size={16} /></button>
          {/* The gold disc continues too; it is a second hand-sized target for the same action, so it stays out of the tab order. */}
          <button type="button" className="continue-strip__go" tabIndex={-1} aria-hidden onClick={() => resume(place, false)}><Chevron size={18} /></button>
        </section>
      )}
    </>
  );
}

/** The hero card at the top of Library · Poems (8.17): the same place, with START OVER beside CONTINUE. */
export function ContinueHero({ owner }: { owner: TabKey }) {
  const found = useContinuePlace(owner);
  const resume = useResume(owner);
  if (!found) return null;
  const { place, poem } = found;
  const couplet = poem.lines.slice(0, 2);
  return (
    <section className="continue-hero" aria-label="Continue reading">
      <span className="continue-hero__corner" aria-hidden><Pattern name={eraArt(poem.eraKey).name} tone="pom" scale={0.5} /></span>
      <div className="continue-hero__top">
        <p className="continue-hero__eyebrow">CONTINUE READING</p>
        <p className="continue-hero__poet">{poem.poetEn.toUpperCase()}</p>
      </div>
      {couplet.length > 0 && (
        <>
          <div className="continue-hero__arabic">
            {couplet.map((l, i) => <p key={i} lang="ar" dir="rtl" className="continue-hero__ar">{l.ar}</p>)}
          </div>
          <p className="continue-hero__en">{couplet.map((l) => l.en).join(' ')}</p>
        </>
      )}
      <div className="continue-hero__progress">
        <div className="continue-hero__bar" role="progressbar" aria-label="Poem progress" aria-valuemin={0} aria-valuemax={place.of} aria-valuenow={place.line}>
          <span style={{ width: `${Math.round((place.line / place.of) * 100)}%` }} />
        </div>
        <p className="continue-hero__at">{place.line >= place.of ? `You read to the end · ${place.of} lines` : `You stopped at line ${place.line} of ${place.of}`}</p>
      </div>
      <div className="continue-hero__actions">
        <button type="button" className="continue-hero__go" aria-label={`Continue reading ${poem.titleEn}, line ${place.line} of ${place.of}`} onClick={() => resume(place, false)}>CONTINUE <Chevron size={18} /></button>
        <button type="button" className="continue-hero__again" onClick={() => resume(place, true)}>START OVER</button>
      </div>
    </section>
  );
}
