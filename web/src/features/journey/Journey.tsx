// Area 9 · Journey and first run (9.1–9.10).
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useSearch } from 'wouter';
import { useQueries, useQueryClient } from '@tanstack/react-query';
import { api } from '@core/api';
import { qk, useCollection, useCollections, useDoors, useEras, useLastRead, usePoem, usePrefs, useProgress, useSetPrefs, useSetProgress, useTonight } from '@core/hooks';
import type { Collection } from '@core/types';
import { Header, Pending, Segmented } from '@ds/primitives';
import { useGoBack } from '@components/navigation';
import { Back, Bookmark, Chevron, Mark } from '@ds/icons';
import { Pattern } from '@ds/Pattern';
import { collectionArt, DoorCard, PathDock } from '@components/index';
import './journey.css';

/** The arched door at the foot of Tonight: tap, or swipe up, to enter the poem. */
function Door({ href }: { href: string }) {
  return (
    <Link href={href} aria-label="Enter the poem" className="enter">
      <svg aria-hidden width="118" height="150" viewBox="0 0 120 152" className="enter__arch">
        <path d="M4 150V72A67.2 67.2 0 0 1 60 5.74 67.2 67.2 0 0 1 116 72v78z" fill="#14120C" stroke="var(--c-accent)" strokeWidth="1.6" />
        <path d="M14 150V76a55.2 55.2 0 0 1 46-54.43A55.2 55.2 0 0 1 106 76v73.2" fill="none" stroke="#5C4C2A" />
      </svg>
      <span className="enter__label"><span lang="ar" className="enter__ar">ادخل</span><span className="enter__en">ENTER</span></span>
    </Link>
  );
}

const Leaf = () => (
  <svg aria-hidden width="24" height="24" viewBox="0 0 120 120">
    <path d="M60 16q-5.72 28.68 22 38t22 38q-22-19.36-44 0T16 92q27.72-9.32 22-38t22-38z" fill="var(--c-accent)" />
    <circle cx="60" cy="40" r="4" fill="var(--c-bg)" />
  </svg>
);

export function TonightScreen() {
  const t = useTonight();
  const poem = usePoem(t.data?.poem.slug ?? '').data;
  const eras = useEras().data;
  const [, nav] = useLocation();
  const startY = useRef<number | null>(null);
  // Straight from the welcome (9.3): the first poem greets the reader by name.
  const query = new URLSearchParams(useSearch());
  const welcome = query.has('welcome');
  // The segment is part of the address (?tab=pathways), so coming back from a journey lands on it again.
  const tab: 'tonight' | 'pathways' = query.get('tab') === 'pathways' ? 'pathways' : 'tonight';
  const setTab = (v: 'tonight' | 'pathways') => nav(v === 'pathways' ? '/journey?tab=pathways' : '/journey', { replace: true });
  const name = usePrefs().data?.displayName?.trim();
  if (tab === 'pathways') return <Pathways onTonight={() => setTab('tonight')} />;
  const step = t.data?.journeyStep;
  // A journey step opens as that step (its end completes it, 9.7); otherwise it ends in the guide’s doors like any poem (2.18).
  const href = !t.data ? '/' : step ? `/p/${t.data.poem.slug}?journey=${step.slug}&step=${step.index}` : `/p/${t.data.poem.slug}?from=tonight`;
  const era = eras?.find((e) => e.slug === t.data?.poem.eraKey);
  const minutes = poem ? Math.max(1, Math.round(poem.lines.length / 4)) : 0;
  const eyebrow = welcome
    ? `WELCOME${name ? `, ${name.toUpperCase()}` : ''} · YOUR FIRST POEM`
    : step ? `CHOSEN FOR YOU · ${step.stepEn.toUpperCase()} ${step.index} OF ${step.titleEn.toUpperCase()}` : 'CHOSEN FOR TONIGHT';
  return (
    <div className="screen journey tonight"
      onTouchStart={(e) => { startY.current = e.touches[0].clientY; }}
      onTouchEnd={(e) => { if (startY.current !== null && startY.current - e.changedTouches[0].clientY > 80) nav(href); startY.current = null; }}>
      <div className="tonight__hero panel">
        <Pattern name="pajarita" />
        <header className="hub-hdr tonight__hdr"><BrandMark /></header>
        <div className="tonight__tabs journey-tabs">
          <Segmented pill label="Journey" value={tab} onChange={setTab} options={TABS} />
        </div>
        {t.data && (
          <div className="tonight__title">
            <p className="tonight__eyebrow">{eyebrow}</p>
            <h1 lang="ar" dir="rtl" className="tonight__ar">{t.data.poem.titleAr}</h1>
            <p className="tonight__en">{t.data.poem.titleEn.toUpperCase()}</p>
          </div>
        )}
      </div>
      {!t.data ? <div className="pad" style={{ paddingTop: 24 }}><Pending of={t} lines={4} /></div> : (
        <main className="tonight__body">
          <p className="tonight__poet"><span lang="ar">{t.data.poem.poetAr}</span> · {t.data.poem.poetEn}</p>
          <p className="tonight__meta">{[era?.nameEn, poem && `${poem.lines.length} lines`, poem && `about ${minutes} min`].filter(Boolean).join(' · ').toUpperCase()}</p>
          <div className="tonight__why">
            <Leaf />
            <div><p className="t-eyebrow">WHY TONIGHT</p><p className="tonight__reason">{t.data.reason}</p></div>
          </div>
        </main>
      )}
      {t.data && (
        <div className="tonight__enter">
          <Door href={href} />
          <span className="tonight__swipe">OR SWIPE UP</span>
        </div>
      )}
    </div>
  );
}

/** The Journey tab is headed by the mark alone (the other tabs use the full logo). */
const BrandMark = () => <span role="img" aria-label="poetry بالعربي" className="brand-mark"><Mark size={26} colour="var(--c-accent)" /></span>;

/** Tonight and Pathways share one tab bar, in the same place on both. */
const TABS: { value: 'tonight' | 'pathways'; label: string }[] = [{ value: 'tonight', label: 'TONIGHT’S POEM' }, { value: 'pathways', label: 'PATHWAYS' }];

function Pathways({ onTonight }: { onTonight: () => void }) {
  const jq = useCollections('journey');
  const journeys = jq.data;
  const prog = useProgress().data;
  // The doors of the last poem the reader finished; none until they have finished one.
  const lastId = useLastRead().data;
  const last = usePoem(lastId ?? '').data;
  const doors = useDoors(lastId).data;
  const tonight = useTonight().data;
  return (
    <div className="screen journey">
      <header className="hub-hdr"><BrandMark /></header>
      <div className="journey__top journey-tabs"><Segmented pill label="Journey" value="pathways" onChange={(v) => v === 'tonight' && onTonight()} options={TABS} /></div>
      <main className="pad stack gap-12" style={{ paddingTop: 20 }}>
        <p className="t-eyebrow t-eyebrow--accent">JOURNEYS</p>
        {!journeys && <Pending of={jq} lines={4} />}
        {journeys?.map((j, i) => {
          const read = prog?.find((x) => x.slug === j.slug)?.position ?? 0;
          const of = j.poemIds.length;
          if (i > 0) {
            return (
              <Link key={j.slug} href={`/journey/${j.slug}`} className="journey-row">
                <span className="journey-row__count">{read}/{of}</span>
                <span className="journey-row__text"><span className="journey-row__title">{j.titleEn}</span>{j.subtitle && <span className="journey-row__sub">{j.subtitle}</span>}</span>
                <Chevron size={16} />
              </Link>
            );
          }
          // The first journey is suggested, never required (9.5).
          const step = tonight?.journeyStep?.slug === j.slug ? tonight.journeyStep : undefined;
          return (
            <Link key={j.slug} href={`/journey/${j.slug}`} className="journey-start">
              <span className="journey-start__head">
                <StartPath read={read} of={of} />
                <span className="journey-start__titles"><span className="journey-start__eyebrow">START HERE · NOT REQUIRED</span><span className="journey-start__title">{j.titleEn}</span></span>
                <span className="journey-start__count">{read} / {of}</span>
              </span>
              <span className="journey-start__intro">{j.intro}{step && ` Tonight’s poem is ${j.stepEn.toLowerCase()} ${step.index}.`}</span>
            </Link>
          );
        })}
        {last && doors?.length ? (
          <section aria-label="From your last poem" className="stack gap-12">
            <p className="t-eyebrow t-eyebrow--accent mt-12">FROM YOUR LAST POEM · {last.titleEn.toUpperCase()}</p>
            {doors.map((d) => <DoorCard key={d.poem.id} door={d} size="path" />)}
          </section>
        ) : null}
      </main>
    </div>
  );
}

/** Seven stones along a path, lit as far as the reader has come. */
function StartPath({ read, of }: { read: number; of: number }) {
  const lit = of ? Math.round((Math.min(read, of) / of) * 7) : 0;
  const stones: [number, number][] = [[10, 90], [22, 70], [38, 58], [56, 62], [72, 48], [86, 30], [104, 22]];
  return (
    <svg aria-hidden="true" width="40" height="40" viewBox="0 0 120 120">
      <path d="M10 90 L22 70 L38 58 L56 62 L72 48 L86 30 L104 22" fill="none" stroke="#5C4C2A" strokeWidth="3" strokeDasharray="2 6" />
      {stones.map(([x, y], k) => <circle key={k} cx={x} cy={y} r={k < lit ? 7 : 6} fill={k < lit ? '#D4B36A' : '#0A0A0D'} stroke="#D4B36A" strokeWidth="3" />)}
    </svg>
  );
}

const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const word = (n: number) => WORDS[n] ?? String(n);

/** A step's poem opens in the reader with the journey in its address, so its end can complete the step. */
const stepHref = (j: Collection, i: number, slugOf?: string) => `/p/${slugOf ?? j.poemIds[i]}?journey=${j.slug}&step=${i + 1}`;

function StepMark({ state }: { state: 'read' | 'next' | 'later' }) {
  return (
    <span className={`step-mark step-mark--${state}`}>
      <Mark size={state === 'next' ? 30 : 24} colour={state === 'later' ? '#4A463E' : state === 'read' ? 'var(--brand-old-gold)' : 'var(--c-accent)'} />
    </span>
  );
}

export function JourneyScreen({ slug }: { slug: string }) {
  const jq = useCollection(slug);
  const j = jq.data;
  const progress = useProgress();
  const prog = progress.data?.find((p) => p.slug === slug);
  const saveProgress = useSetProgress();
  const goBack = useGoBack();
  const poems = useQueries({ queries: (j?.poemIds ?? []).map((id) => ({ queryKey: ['poem', id], queryFn: () => api.poems.get(id) })) });
  if (!j) return <div className="screen pad" style={{ paddingTop: 120 }} aria-busy="true"><Pending of={jq} lines={7} /></div>;
  const of = j.poemIds.length;
  const pos = Math.min(prog?.position ?? 0, of);
  const step = j.stepEn.toUpperCase();
  const nextPoem = poems[pos]?.data;
  const saved = prog?.saved ?? false;
  const toggleSave = () => saveProgress.mutate({ slug, position: pos, saved: !saved, completedAt: prog?.completedAt });
  return (
    <div className="screen journey">
      <Header onBack={() => goBack('/journey')} right={
        <button className="icon-btn" disabled={progress.isPending || saveProgress.isPending} aria-pressed={saved} aria-label={saved ? 'Saved' : 'Save'} onClick={toggleSave}><Bookmark style={saved ? { fill: 'currentColor' } : undefined} /></button>
      } />
      <main className="journey__main">
        {saveProgress.isError && <p role="alert">Couldn’t update this journey. Try again.</p>}
        <div className="row between" style={{ alignItems: 'baseline' }}>
          <p className="t-eyebrow t-eyebrow--accent">JOURNEY · {pos} OF {of} READ</p>
          <span lang="ar" className="journey__ar">{j.titleAr}</span>
        </div>
        <h1 className="journey__title">{j.titleEn}</h1>
        <p className="journey__intro">{j.intro}</p>
        <ol className="steps">
          {j.poemIds.map((id, i) => {
            const p = poems[i]?.data;
            const state = i < pos ? 'read' : i === pos ? 'next' : 'later';
            const theme = j.themes?.[i] ?? p?.titleEn;
            return (
              <li key={`${id}-${i}`}>
                <Link href={stepHref(j, i, p?.slug)} className={`step step--${state}`}>
                  <StepMark state={state} />
                  <span className="step__text">
                    <span className="step__label">{step} {i + 1}{state === 'read' ? ' · READ' : state === 'next' ? ' · NEXT' : ''}</span>
                    <span className="step__title">{[theme, p?.poetEn].filter(Boolean).join(' · ') || '…'}</span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ol>
      </main>
      <PathDock label="JOURNEY" pos={pos} of={of} title={j.titleEn} next={pos < of ? { href: stepHref(j, pos, nextPoem?.slug), label: `${step} ${pos + 1}` } : undefined} />
    </div>
  );
}

/** A step counts as read when its last verse is reached. */
export function JourneyReaderEnd({ slug, step, atEnd }: { slug: string; step: number; atEnd: boolean }) {
  const collection = useCollection(slug);
  const j = collection.data;
  const of = j?.poemIds.length ?? 0;
  const qc = useQueryClient();

  useEffect(() => {
    if (!atEnd || step > of) return;
    (async () => {
      const mine = (await api.collections.progress()).find((p) => p.slug === slug);
      if ((mine?.position ?? 0) >= step) return;
      await api.collections.setProgress({ slug, position: step, saved: true, completedAt: step === of ? Date.now() : undefined });
      await qc.invalidateQueries({ queryKey: qk.progress });
    })().catch(() => {});
  }, [atEnd, of, qc, slug, step]);

  if (!j) return <div className="step-done"><Pending of={collection} lines={3} /></div>;
  if (step > of) return null;
  return <StepContinuation j={j} step={step} atEnd={atEnd} />;
}

/** Keep the standalone completion route available for existing links. */
export function StepDone({ slug, step }: { slug: string; step: number }) {
  const collection = useCollection(slug);
  const goBack = useGoBack();
  const j = collection.data;
  if (!j) return <main className="screen pad" style={{ paddingTop: 120 }}><Pending of={collection} lines={5} /></main>;
  const href = collectionHref(j);
  return (
    <div className="screen journey">
      <header className="step-done__top">
        <button className="icon-btn" aria-label="Back to the poem" onClick={() => goBack(href)}><Back /></button>
      </header>
      {Number.isInteger(step) && step > 0 && step <= j.poemIds.length
        ? <StepContinuation j={j} step={step} atEnd />
        : <Link className="step-done__all pad" href={href}>{j.titleEn}<Chevron /></Link>}
    </div>
  );
}

const collectionHref = (j: Collection) => `/${j.kind}/${j.slug}`;
const resetScroll = () => requestAnimationFrame(() => window.scrollTo(0, 0));

function StepContinuation({ j, step, atEnd }: { j: Collection; step: number; atEnd: boolean }) {
  const of = j.poemIds.length;
  const progress = useProgress().data?.find((p) => p.slug === j.slug);
  const read = Math.min(of, Math.max(progress?.position ?? 0, atEnd ? step : 0));
  const finished = read === of && step === of;
  return (
    <section className="step-done" aria-label={`${j.titleEn} progress`}>
      <h2 className="t-eyebrow step-done__name">{j.titleEn.toUpperCase()}</h2>
      <div className="step-done__marks" role="img" aria-label={`${read} of ${of} read, current ${j.stepEn.toLowerCase()} ${step}`}>
        {j.poemIds.map((_, i) => <span key={i} className={i === step - 1 ? 'is-now' : ''}><StepMark state={i < read ? 'read' : 'later'} /></span>)}
      </div>
      {step < of ? <NextStep j={j} step={step} /> : finished ? <JourneyCompletion j={j} /> : null}
      <Link href={collectionHref(j)} className="step-done__all" onClick={resetScroll}>See all {word(of)}<Chevron /></Link>
      {finished ? <Link className="step-done__tonight" href="/journey" onClick={resetScroll}>BACK TO TONIGHT</Link> : null}
    </section>
  );
}

function NextStep({ j, step }: { j: Collection; step: number }) {
  const next = usePoem(j.poemIds[step]);
  const theme = j.themes?.[step];
  const label = j.stepEn.toUpperCase();
  return (
    <div className="step-done__next">
      <h3 className="t-eyebrow t-eyebrow--accent">THE NEXT {label}</h3>
      {!next.data ? <Pending of={next} lines={3} /> : (
        <Link href={stepHref(j, step, next.data.slug)} className="next-step panel" onClick={resetScroll} style={{ background: j.colour }}>
          <Pattern {...collectionArt(j)} scale={0.7} scrim={0.78} />
          <span className="next-step__label">{label} {step + 1} OF {j.poemIds.length}{theme ? ` · ${theme.toUpperCase()}` : ''}</span>
          <span lang="ar" dir="rtl" className="next-step__ar">{next.data.lines[0]?.ar}</span>
          <span className="next-step__en">{next.data.lines[0]?.en}</span>
          <span className="next-step__foot">
            <span>{next.data.poetEn} <span className="next-step__poet-ar">· <bdi lang="ar" dir="rtl">{next.data.poetAr}</bdi></span></span>
            <span className="next-step__read">
              <span className="next-step__read-label">READ</span>
              <Chevron size={16} />
            </span>
          </span>
        </Link>
      )}
    </div>
  );
}

/** 9.8 The last step read: the whole journey complete, and where to go next. */
function JourneyCompletion({ j }: { j: Collection }) {
  const others = useCollections('journey').data?.filter((x) => x.slug !== j.slug).slice(0, 2) ?? [];
  const prog = useProgress().data;
  return (
    <div className="journey-done">
      <div className="journey-done__mark"><Mark size={120} colour="var(--c-accent)" /></div>
      <div className="journey-done__head">
        <p lang="ar" className="journey-done__ar">{j.titleAr}</p>
        <h3 className="journey-done__title">All {word(j.poemIds.length)}, complete.</h3>
      </div>
      {others.length > 0 && (
        <>
          <p className="t-eyebrow t-eyebrow--accent journey-done__next">YOUR NEXT JOURNEY</p>
          {others.map((o) => (
            <Link key={o.slug} href={collectionHref(o)} className="journey-row" onClick={resetScroll}>
              <span className="journey-row__count">{prog?.find((x) => x.slug === o.slug)?.position ?? 0}/{o.poemIds.length}</span>
              <span className="journey-row__text"><span className="journey-row__title">{o.titleEn}</span>{o.subtitle && <span className="journey-row__sub">{o.subtitle}</span>}</span>
              <Chevron size={16} />
            </Link>
          ))}
        </>
      )}
    </div>
  );
}


const READ_OPTS = [
  { under: 'nothing', en: 'Arabic only', desc: 'The poem as it was written.', ar: 'عربي فقط' },
  { under: 'english', en: 'With translation', desc: 'English under every line.', ar: 'مع الترجمة' },
  { under: 'sounds', en: 'With sounds', desc: 'How it sounds in Latin letters, plus the English.', ar: 'مع النطق' },
] as const;

export function WelcomeFlow({ onDone }: { onDone: (firstPoemSlug: string) => void }) {
  const tonight = useTonight().data;
  const [step, setStep] = useState(0);
  const [name, setName] = useState('');
  const set = useSetPrefs();
  const [under, setUnder] = useState<'nothing' | 'english' | 'sounds'>('english');
  const dots = (
    <div className="welcome__dots" aria-label={`Step ${step + 1} of 2`}>{[0, 1].map((i) => <span key={i} className={i === step ? 'is-on' : ''} />)}</div>
  );
  if (step === 0) {
    const next = () => { if (name.trim()) set.mutate({ displayName: name.trim() }); setStep(1); };
    return (
      <div className="screen screen--bare journey welcome welcome--hello">
        <div className="welcome__mark"><Mark size={88} colour="var(--c-accent)" /></div>
        <div className="welcome__hello">
          <p lang="ar" className="welcome__ar">أهلاً بك</p>
          <h1 className="welcome__en">Welcome</h1>
          <p className="welcome__lede">A poem a night, chosen for you, from fourteen centuries of Arabic verse.</p>
        </div>
        <label className="welcome__name">
          <span className="t-eyebrow">WHAT SHOULD THE GUIDE CALL YOU?</span>
          <input className="welcome__input" aria-label="Your name" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && next()} />
          <span className="welcome__help">Just a first name. Optional.</span>
        </label>
        <div style={{ flex: 1 }} />
        {dots}
        <button className="btn btn--primary btn--block welcome__go" onClick={next}>Continue</button>
        <button className="welcome__skip" onClick={() => setStep(1)}>SKIP</button>
      </div>
    );
  }
  const who = name.trim() ? `${name.trim().toUpperCase()}, ` : '';
  return (
    <div className="screen screen--bare journey welcome welcome--read">
      <div className="welcome__mark-sm"><Mark size={40} colour="var(--c-accent)" /></div>
      <div className="welcome__read-head">
        <p className="t-eyebrow t-eyebrow--accent">{who ? `${who}HOW WOULD YOU LIKE TO READ?` : 'HOW WOULD YOU LIKE TO READ?'}</p>
        <div className="welcome__read-title"><h1>Your reading</h1><span lang="ar">كيف تقرأ</span></div>
      </div>
      <div role="radiogroup" aria-label="Your reading" className="stack gap-10 welcome__opts">
        {READ_OPTS.map((o) => (
          <button key={o.under} role="radio" aria-checked={under === o.under} className={`read-opt${under === o.under ? ' read-opt--on' : ''}`} onClick={() => setUnder(o.under)}>
            <span className="read-opt__head">
              <span className="read-opt__dot" aria-hidden />
              <span className="read-opt__label"><span className="read-opt__name">{o.en}</span><span className="read-opt__desc">{o.desc}</span></span>
              <span lang="ar" className="read-opt__ar">{o.ar}</span>
            </span>
            <span className="read-opt__sample">
              <span lang="ar" dir="rtl" className="read-opt__verse">قِفا نَبكِ مِن ذِكرى حَبيبٍ ومَنزِلِ</span>
              {o.under === 'sounds' && <span className="read-opt__sounds">qifā nabki min dhikrā ḥabībin wa-manzili</span>}
              {o.under !== 'nothing' && <span className="read-opt__en">Stop, let us weep for a beloved and a dwelling</span>}
            </span>
          </button>
        ))}
      </div>
      <p className="welcome__later">Change it anytime in You · Translation and sounds.</p>
      <div style={{ flex: 1 }} />
      {dots}
      <button className="btn btn--primary btn--block welcome__go" onClick={() => { set.mutate({ under }); onDone(tonight?.poem.slug ?? ''); }}>BEGIN WITH TONIGHT’S POEM</button>
    </div>
  );
}
