import { useLayoutEffect, useRef } from 'react';
import { Link } from 'wouter';
import { useCollection, usePoem, usePrefs } from '@core/hooks';
import { stripMarks } from '@core/logic/arabic';
import { transliterate } from '@core/logic/transliterate';
import { BrandLogo } from '@components/index';
import { useResolvedPage } from '@components/pagePreference';
import { Mark } from '@ds/icons';
import { Skeleton } from '@ds/primitives';
import { welcomeReciterNames, type WelcomeChoices } from './model';
import { useArabicName } from './arabicName';
import './finish.css';

const firstJourney = 'twelve-poems-centuries-of-arabic-verse';
const reading = { nothing: 'Arabic only', english: 'With English', sounds: 'With sounds' };
const pages = {
  night: ['Night', 'ليل'],
  parchment: ['Parchment', 'رَقّ'],
  indigo: ['Indigo', 'نيل'],
};

export function Threshold({ choices, onEdit, onContinue, pending, error, onContinueWithoutSaving }: {
  choices: WelcomeChoices;
  onEdit: (step: 1 | 2 | 3 | 4) => void;
  onContinue: () => void;
  pending?: boolean;
  error?: string | null;
  onContinueWithoutSaving: () => void;
}) {
  const name = choices.displayName.trim();
  const nameAr = useArabicName(name);
  const { voice: voiceId } = choices;
  const { en: voice, ar: voiceAr } = voiceId === 'Orus' || voiceId === 'Sulafat'
    ? welcomeReciterNames[voiceId]
    : { en: voiceId, ar: '' };
  const [page, pageAr] = pages[useResolvedPage(choices)];
  const tiles = [
    { step: 1, label: 'Name', value: name || 'Not set', ar: nameAr },
    { step: 2, label: 'Reading', value: reading[choices.under] },
    { step: 3, label: 'Reciter', value: voice, ar: voiceAr },
    { step: 4, label: 'Page', value: choices.autoPage ? `Auto · ${page}` : page, ar: pageAr },
  ] as const;

  return (
    <section className="welcome-finish welcome-threshold" aria-labelledby="welcome-threshold-title">
      <div className="welcome-threshold__mark welcome-settling-mark"><Mark size={128} weight={0.7} /></div>
      <div className="welcome-threshold__greeting">
        <p lang="ar" dir="rtl">{nameAr ? <>أهلاً يا <bdi>{nameAr}</bdi></> : 'أهلاً بك'}</p>
        <h1 id="welcome-threshold-title">{name ? <>Welcome, <bdi>{name}</bdi>.</> : 'Welcome.'}</h1>
        <p>Your first poem is ready.</p>
      </div>
      <p className="welcome-threshold__label">Your choices · tap to change</p>
      <div className="welcome-threshold__tiles">
        {tiles.map(({ step, label, value, ...local }) => (
          <button type="button" key={step} onClick={() => onEdit(step)} disabled={pending}>
            <span>{label}</span>
            <strong><bdi>{value}</bdi>{'ar' in local && local.ar && <span lang="ar" dir="rtl">{local.ar}</span>}</strong>
          </button>
        ))}
      </div>
      <div className="welcome-threshold__actions">
        {error && <p role="alert" className="welcome-finish__notice">{error}</p>}
        <button type="button" className="btn btn--primary btn--block" disabled={pending} onClick={onContinue}>
          {pending ? 'Saving choices…' : error ? 'Retry' : 'Read the first poem'}
        </button>
        {error && <button type="button" className="link-btn" disabled={pending} onClick={onContinueWithoutSaving}>Continue without saving</button>}
      </div>
    </section>
  );
}

export function Landing({ onEnter }: { onEnter?: (href: string) => void } = {}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }, []);
  const journey = useCollection(firstJourney);
  const collection = journey.data;
  const firstId = collection?.poemIds[0] ?? '';
  const poemQuery = usePoem(firstId);
  const poem = poemQuery.data;
  const prefs = usePrefs().data;
  const name = prefs?.displayName?.trim();
  const showMarks = prefs?.vowelMarks ?? true;
  const under = prefs?.under ?? 'english';
  const loading = journey.isPending || (Boolean(firstId) && poemQuery.isPending);
  const excerpt = poem?.lines.filter((line) => line.ar.trim()).slice(0, 2);
  const href = poem && collection
    ? `/p/${encodeURIComponent(poem.slug || poem.id)}?journey=${encodeURIComponent(collection.slug)}&step=1`
    : '';

  return (
    <main className="welcome-finish welcome-landing" aria-labelledby="welcome-landing-title">
      <header className="welcome-landing__logo"><BrandLogo /></header>
      <h1 id="welcome-landing-title" ref={heading} tabIndex={-1}>{name ? <>Good evening, <bdi>{name}</bdi>.</> : 'Good evening.'}</h1>
      <section className="welcome-landing__arch" aria-label="First poem" aria-busy={loading}>
        {loading ? (
          <div className="welcome-landing__placeholder" role="status">
            <p>Opening the first poem…</p>
            <Skeleton lines={3} />
          </div>
        ) : poem && collection ? (
          <>
            <p className="welcome-landing__index">{collection.titleEn.split(',')[0]} · {collection.stepEn} 1 of {collection.poemIds.length}</p>
            {collection.themes?.[0] && <p className="welcome-landing__question">{collection.themes[0]}</p>}
            <h2 lang="ar" dir="rtl">{poem.titleAr}</h2>
            <p className="welcome-landing__english-title">{poem.titleEn}</p>
            <p className="welcome-landing__poet">{poem.poetEn} · <span lang="ar" dir="rtl">{poem.poetAr}</span></p>
            {excerpt?.length ? (
              <div className="welcome-landing__excerpt">
                {excerpt.map((line, index) => (
                  <div key={index}>
                    <p lang="ar" dir="rtl">{showMarks ? line.ar : line.plain ?? stripMarks(line.ar)}</p>
                    {under === 'sounds' && <p className="welcome-landing__sounds">{transliterate(line.ar)}</p>}
                    {under !== 'nothing' && line.en && <p className="welcome-landing__translation" lang="en">{line.en}</p>}
                  </div>
                ))}
              </div>
            ) : <p className="welcome-finish__notice">An excerpt isn’t available.</p>}
            {onEnter
              ? <button type="button" className="btn btn--primary welcome-landing__enter" onClick={() => onEnter(href)}>Enter</button>
              : <Link href={href} className="btn btn--primary welcome-landing__enter">Enter</Link>}
          </>
        ) : (
          <div className="welcome-landing__placeholder">
            <p role="alert">The first poem didn’t load.</p>
            <button type="button" className="btn" onClick={() => void (firstId ? poemQuery.refetch() : journey.refetch())}>Try again</button>
          </div>
        )}
      </section>
      <nav className="welcome-landing__exits" aria-label="Other ways to explore">
        <Link href="/journey?tab=pathways">Other paths <span lang="ar" dir="rtl">طرق</span></Link>
        <Link href="/explore">Look around <span lang="ar" dir="rtl">تجوّل</span></Link>
      </nav>
    </main>
  );
}
