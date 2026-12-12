import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import type { PageColour, UnderArabic } from '@core/types';
import { stripMarks } from '@core/logic/arabic';
import { Mark } from '@ds/icons';
import { stopPreview } from '@components/voicePreview';
import { resolvePage, type WelcomeChoices } from './model';
import './setup.css';

const NAME_SPELLINGS: Record<string, string> = {
  nour: 'نور', noor: 'نور', layla: 'ليلى', leila: 'ليلى', laila: 'ليلى',
  sara: 'سارة', sarah: 'سارة', omar: 'عمر', umar: 'عمر', adam: 'آدم',
  yusuf: 'يوسف', yousef: 'يوسف', youssef: 'يوسف', maryam: 'مريم', mariam: 'مريم',
  ali: 'علي', sami: 'سامي', maya: 'مايا', rami: 'رامي', amira: 'أميرة',
  karim: 'كريم', kareem: 'كريم', zayn: 'زين', zain: 'زين', salma: 'سلمى',
  khalid: 'خالد', huda: 'هدى', rania: 'رانيا', tariq: 'طارق', nadia: 'نادية',
  fatima: 'فاطمة', ahmed: 'أحمد', ahmad: 'أحمد', hassan: 'حسن', lina: 'لينا',
  dina: 'دينا', hana: 'هناء', yasmin: 'ياسمين', jamal: 'جمال',
  john: 'جون', emily: 'إميلي', emma: 'إيما', alex: 'أليكس', james: 'جيمس', morgan: 'مورغان',
};

const LATIN_SOUNDS: Record<string, string> = {
  sh: 'ش', ch: 'تش', kh: 'خ', gh: 'غ', th: 'ث', dh: 'ذ', ph: 'ف',
  oo: 'و', ee: 'ي', ou: 'و', a: 'ا', b: 'ب', c: 'ك', d: 'د', e: 'ي',
  f: 'ف', g: 'ج', h: 'ه', i: 'ي', j: 'ج', k: 'ك', l: 'ل', m: 'م', n: 'ن',
  o: 'و', p: 'ب', q: 'ق', r: 'ر', s: 'س', t: 'ت', u: 'و', v: 'ف', w: 'و', x: 'كس',
  y: 'ي', z: 'ز',
};

export function arabicName(name: string) {
  return name.trim().split(/\s+/u).map((word) => {
    if (/\p{Script=Arabic}/u.test(word)) return word;
    const key = word.normalize('NFKD').replace(/\p{Mark}/gu, '').toLowerCase();
    if (Object.hasOwn(NAME_SPELLINGS, key)) return NAME_SPELLINGS[key];
    return key.replace(/sh|ch|kh|gh|th|dh|ph|oo|ee|ou|[a-z]/gu, (sound) => LATIN_SOUNDS[sound]);
  }).join(' ');
}

type SetupProps = {
  step: 1 | 2 | 3 | 4;
  choices: WelcomeChoices;
  onChange: (patch: Partial<WelcomeChoices>) => void;
  onNext: () => void;
};

type StepProps = Pick<SetupProps, 'choices' | 'onChange'>;

function Heading({ ar, children, note }: { ar: string; children: ReactNode; note?: string }) {
  return (
    <header className="welcome-setup__heading">
      <p lang="ar" dir="rtl" className="welcome-setup__heading-ar">{ar}</p>
      <h1>{children}</h1>
      {note && <p className="welcome-setup__subtitle">{note}</p>}
    </header>
  );
}

function SetupSwitch({ on, onChange, label }: { on: boolean; onChange: (value: boolean) => void; label: string }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} className="welcome-setup__toggle" onClick={() => onChange(!on)} />;
}

function NameStep({ choices, onChange }: StepProps) {
  const name = choices.displayName.trim();
  const ar = arabicName(name);
  return (
    <>
      <Heading ar="اسمك" note="Just a first name, if you like.">What should the guide call you?</Heading>
      <input
        className="welcome-setup__name"
        name="given-name"
        autoComplete="given-name"
        enterKeyHint="next"
        maxLength={60}
        dir="auto"
        aria-label="Your first name"
        placeholder="Your first name"
        value={choices.displayName}
        onChange={(event) => onChange({ displayName: event.target.value })}
      />
      <div className="welcome-setup__greeting" aria-label="Greeting preview">
        <p>How the guide will greet you</p>
        <p key={`ar:${ar}`} className="welcome-setup__greeting-ar" lang="ar" dir="rtl">
          {ar ? <>مساء الخير يا <bdi>{ar}</bdi></> : 'مساء الخير'}
        </p>
        <p key={`en:${name}`} className="welcome-setup__greeting-en">
          {name ? <>Good evening, <bdi>{name}</bdi>.</> : 'Good evening.'}
        </p>
      </div>
    </>
  );
}

/** Keep focus and selection together when a keyboard user moves through a choice group. */
function moveChoice(event: KeyboardEvent<HTMLDivElement>) {
  const keys = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'];
  const focused = (event.target as HTMLElement).closest('[role="radio"]');
  if (!keys.includes(event.key) || !focused) return;
  const radios = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button[role="radio"]')];
  const current = radios.indexOf(focused as HTMLButtonElement);
  let next = 0;
  if (event.key === 'End') next = radios.length - 1;
  else if (event.key !== 'Home') {
    const direction = ['ArrowRight', 'ArrowDown'].includes(event.key) ? 1 : -1;
    next = (current + direction + radios.length) % radios.length;
  }
  event.preventDefault();
  radios[next]?.focus();
  radios[next]?.click();
}

const LENSES: { value: UnderArabic; en: string; ar: string; description: string }[] = [
  { value: 'nothing', en: 'Arabic', ar: 'عربي', description: 'The poem as it was written. For fluent readers.' },
  { value: 'english', en: '+ English', ar: 'مع الترجمة', description: 'English under every line. Most people read this way.' },
  { value: 'sounds', en: '+ Sounds', ar: 'مع النطق', description: 'How it sounds in Latin letters, then what it means.' },
];

const READING_LINES = [
  { ar: 'وَما حُبُّ الدِيارِ شَغَفنَ قَلبي', sounds: 'wa-mā ḥubbu d-diyāri shaghafna qalbī', en: 'It is not love of the dwellings that took my heart,' },
  { ar: 'وَلَكِن حُبُّ مَن سَكَنَ الدِيارا', sounds: 'wa-lākin ḥubbu man sakana d-diyārā', en: 'but love of the one who lived in them.' },
];

function ReadingLayer({ text, visible, sounds }: { text: string; visible: boolean; sounds?: boolean }) {
  return (
    <div className={sounds ? 'welcome-setup__layer welcome-setup__layer--sounds' : 'welcome-setup__layer'} data-text={text}>
      <div data-visible={visible} aria-hidden={!visible}><span>{text}</span></div>
    </div>
  );
}

function ReadingStep({ choices, onChange }: StepProps) {
  const lensIndex = LENSES.findIndex(({ value }) => value === choices.under);
  return (
    <>
      <Heading ar="القراءة">How would you like to read?</Heading>
      <div className="welcome-setup__verse" aria-label="Reading preview">
        {READING_LINES.map((line) => (
          <div key={line.ar} className="welcome-setup__hemistich">
            <p lang="ar" dir="rtl">
              <span data-visible={choices.vowelMarks} aria-hidden={!choices.vowelMarks}>{line.ar}</span>
              <span data-visible={!choices.vowelMarks} aria-hidden={choices.vowelMarks}>{stripMarks(line.ar)}</span>
            </p>
            <ReadingLayer text={line.sounds} visible={choices.under === 'sounds'} sounds />
            <ReadingLayer text={line.en} visible={choices.under !== 'nothing'} />
          </div>
        ))}
      </div>
      <div className="welcome-setup__lens" role="radiogroup" aria-label="Reading lens" data-lens={lensIndex} onKeyDown={moveChoice}>
        <span className="welcome-setup__lens-thumb" aria-hidden />
        {LENSES.map(({ value, en, ar }) => (
          <button type="button" key={value} role="radio" aria-checked={choices.under === value} tabIndex={choices.under === value ? 0 : -1} onClick={() => onChange({ under: value })}>
            <span>{en}</span><span lang="ar" dir="rtl">{ar}</span>
          </button>
        ))}
      </div>
      <p className="welcome-setup__lens-description" key={choices.under}>{LENSES[lensIndex]?.description}</p>
      <div className="welcome-setup__switch">
        <div><p>Vowel marks <span lang="ar" dir="rtl">تشكيل</span></p><small>A guide to pronouncing every word.</small></div>
        <SetupSwitch label="Vowel marks" on={choices.vowelMarks} onChange={(vowelMarks) => onChange({ vowelMarks })} />
      </div>
    </>
  );
}

const RECITER_LINES = [
  { ar: 'الْخَيْلُ وَاللَّيْلُ وَالْبَيْدَاءُ تَعْرِفُنِي', en: 'The horses, the night and the desert know me,' },
  { ar: 'وَالسَّيْفُ وَالرُّمْحُ وَالْقِرْطَاسُ وَالْقَلَمُ', en: 'the sword, the lance, the page and the pen.' },
];

// The final couplet of catalog excerpt 89740, clipped from its two stored recitations.
// Subtract each file's trim offset (73.64 s for Orus, 89.14 s for Sulafat) from its stored word starts.
const RECITERS = [
  { id: 'Sulafat', en: 'Widad', ar: 'وداد', meaning: 'affection', gender: 'Female', quote: 'I read slowly, like a letter opened at night.', cues: [0.22, 0.86, 1.58, 2.62, 4.14, 4.94, 5.90, 7.02] },
  { id: 'Orus', en: 'Azzam', ar: 'عزّام', meaning: 'resolve', gender: 'Male', quote: 'I read it the way it was first said: aloud, across a fire.', cues: [0.12, 0.60, 1.16, 1.80, 3.00, 3.80, 4.44, 5.48] },
] as const;

type Voice = (typeof RECITERS)[number];

function Ring() {
  return (
    <svg className="welcome-setup__ring-art" viewBox="0 0 184 184" aria-hidden>
      <circle className="welcome-setup__ripple" cx="92" cy="92" r="80" />
      <circle className="welcome-setup__ripple welcome-setup__ripple--second" cx="92" cy="92" r="80" />
      <g className="welcome-setup__spin">
        <rect className="welcome-setup__ring-square" x="27" y="27" width="130" height="130" />
        <g transform="rotate(45 92 92)"><rect className="welcome-setup__ring-square" x="27" y="27" width="130" height="130" /></g>
      </g>
      <g transform="rotate(22.5 92 92)"><rect className="welcome-setup__ring-square welcome-setup__ring-square--inner" x="46" y="46" width="92" height="92" /></g>
      <g transform="rotate(67.5 92 92)"><rect className="welcome-setup__ring-square welcome-setup__ring-square--inner" x="46" y="46" width="92" height="92" /></g>
    </svg>
  );
}

type Preview = { audio: HTMLAudioElement; frame: number; voice: Voice; dispose: () => void };

function ReciterStep({ choices, onChange }: StepProps) {
  const [playing, setPlaying] = useState<Voice['id']>();
  const [word, setWord] = useState(-1);
  const [error, setError] = useState(false);
  const [lastVoice, setLastVoice] = useState<Voice>();
  const preview = useRef<Preview | null>(null);
  const selected = RECITERS.find((voice) => voice.id === choices.voice);
  const featured = selected ?? lastVoice ?? RECITERS[1];

  useEffect(() => () => {
    preview.current?.dispose();
    preview.current = null;
  }, []);

  function stop() {
    preview.current?.dispose();
    preview.current = null;
    setPlaying(undefined);
    setWord(-1);
  }

  function play(voice: Voice) {
    const same = preview.current?.voice.id === voice.id;
    stop();
    setError(false);
    if (same) return;
    stopPreview();
    setLastVoice(voice);
    const audio = new Audio(`${import.meta.env.BASE_URL}voices/onboarding/${voice.id}.m4a`);
    const next: Preview = {
      audio,
      frame: 0,
      voice,
      dispose() {
        cancelAnimationFrame(next.frame);
        audio.removeEventListener('ended', finish);
        audio.removeEventListener('error', failed);
        audio.pause();
      },
    };
    preview.current = next;
    function failed() {
      if (preview.current !== next) return;
      stop();
      setError(true);
    }
    function finish() {
      if (preview.current === next) stop();
    }
    function tick() {
      if (preview.current !== next) return;
      const upcoming = voice.cues.findIndex((cue) => cue > audio.currentTime);
      setWord((upcoming < 0 ? voice.cues.length : upcoming) - 1);
      next.frame = requestAnimationFrame(tick);
    }
    audio.addEventListener('ended', finish);
    audio.addEventListener('error', failed);
    void audio.play().then(() => {
      if (preview.current !== next) return;
      setPlaying(voice.id);
      tick();
    }).catch(failed);
  }

  return (
    <>
      <Heading ar="القارئ">Who should read to you?</Heading>
      <button type="button" className="welcome-setup__ring" aria-label={playing ? 'Stop sample' : `Play ${featured.en} sample`} data-playing={!!playing} onClick={() => play(featured)}>
        <Ring />
        <span key={featured.id} className="welcome-setup__voice-name" data-gender={featured.gender}>
          <span lang="ar" dir="rtl">{featured.ar}</span><i>{featured.en} · “{featured.meaning}”</i>
        </span>
      </button>
      <div className="welcome-setup__reciter-verse" aria-label="Recitation excerpt">
        {RECITER_LINES.map((line, lineIndex) => (
          <div key={line.ar}>
            <p lang="ar" dir="rtl">
              {line.ar.split(' ').map((text, wordIndex) => {
                const index = lineIndex * 4 + wordIndex;
                return <span key={text} data-word={word === index ? 'current' : word > index ? 'read' : 'waiting'}>{text}{' '}</span>;
              })}
            </p>
            <p>{line.en}</p>
          </div>
        ))}
      </div>
      <div className="welcome-setup__reciters" role="radiogroup" aria-label="Reciter" onKeyDown={moveChoice}>
        {RECITERS.map((voice) => (
          <button
            type="button"
            key={voice.id}
            role="radio"
            tabIndex={(selected?.id ?? RECITERS[0].id) === voice.id ? 0 : -1}
            aria-checked={selected?.id === voice.id}
            data-gender={voice.gender}
            data-playing={playing === voice.id}
            onClick={() => { onChange({ voice: voice.id }); play(voice); }}
          >
            <span className="welcome-setup__reciter-label">
              <span>{voice.en}</span>
              <span lang="ar" dir="rtl">{voice.ar}</span>
              <small>{voice.gender}</small>
            </span>
            <q>{voice.quote}</q>
            {playing === voice.id && <span className="welcome-setup__bars" aria-hidden><i /><i /><i /><i /></span>}
          </button>
        ))}
      </div>
      {!selected && <p className="welcome-setup__status">Current reciter: {choices.voice}. Pick a voice to change it.</p>}
      {error && <p role="alert" className="welcome-setup__status">The sample couldn’t play. <button type="button" onClick={() => play(featured)}>Try again</button></p>}
    </>
  );
}

const PAGES: { page: PageColour; en: string; ar: string }[] = [
  { page: 'night', en: 'Night', ar: 'ليل' },
  { page: 'parchment', en: 'Parchment', ar: 'رَقّ' },
  { page: 'indigo', en: 'Indigo', ar: 'نيل' },
];

function PageStep({ choices, onChange }: StepProps) {
  const transition = useRef<ViewTransition | null>(null);
  const pending = useRef({ ...choices });
  useEffect(() => {
    pending.current = { ...choices };
  }, [choices]);
  useEffect(() => () => { transition.current?.skipTransition(); }, []);
  const page = resolvePage(choices);

  function pick(patch: Partial<WelcomeChoices>, swatch: HTMLElement | null) {
    const before = pending.current;
    pending.current = { ...before, ...patch };
    transition.current?.skipTransition();
    if (!document.startViewTransition || !swatch || matchMedia('(prefers-reduced-motion: reduce)').matches ||
        resolvePage(before) === resolvePage(pending.current)) {
      onChange(pending.current);
      return;
    }
    const root = document.documentElement;
    const rect = swatch.getBoundingClientRect();
    root.style.setProperty('--welcome-reveal-x', `${rect.left + rect.width / 2}px`);
    root.style.setProperty('--welcome-reveal-y', `${rect.top + rect.height / 3}px`);
    root.dataset.welcomePageReveal = '';
    const active = document.startViewTransition(() => {
      if (transition.current === active) flushSync(() => onChange(pending.current));
    });
    transition.current = active;
    void active.finished.finally(() => {
      if (transition.current !== active) return;
      transition.current = null;
      delete root.dataset.welcomePageReveal;
      root.style.removeProperty('--welcome-reveal-x');
      root.style.removeProperty('--welcome-reveal-y');
    }).catch(() => {});
  }

  return (
    <>
      <Heading ar="الصفحة" note="The colour of the paper you read on.">Choose your page.</Heading>
      <div className="welcome-setup__swatches" role="radiogroup" aria-label="Page colour" onKeyDown={moveChoice}>
        {PAGES.map(({ page: option, en, ar }) => (
          <button type="button" key={option} aria-label={en} role="radio" aria-checked={page === option} tabIndex={page === option ? 0 : -1} onClick={(event) => pick({ page: option, autoPage: false }, event.currentTarget.firstElementChild as HTMLElement)}>
            <span className="welcome-setup__swatch-preview" data-page={option} aria-hidden>
              <span className="welcome-setup__swatch-check">✓</span>
              <span className="welcome-setup__swatch-title" lang="ar" dir="rtl">قفا نبك</span>
              <span className="welcome-setup__swatch-verse" lang="ar" dir="rtl">قِفا نَبكِ مِن ذِكرى<br />حَبيبٍ وَمَنزِلِ</span>
              <i>Stop, let us weep for a beloved and a dwelling</i>
              <Mark size={18} colour="var(--c-accent)" />
            </span>
            <span>{en}</span><span className="welcome-setup__swatch-label-ar" lang="ar" dir="rtl">{ar}</span>
          </button>
        ))}
      </div>
      <div className="welcome-setup__switch welcome-setup__switch--automatic">
        <div><p>Match my device</p><small>Night after dark, Parchment by day.</small></div>
        <SetupSwitch label="Match my device" on={choices.autoPage} onChange={(autoPage) => {
          const option = resolvePage({ ...choices, autoPage }, new Date());
          const swatch = document.querySelector<HTMLElement>(`.welcome-setup__swatch-preview[data-page="${option}"]`);
          pick({ autoPage, ...(autoPage ? {} : { page }) }, swatch);
        }} />
      </div>
    </>
  );
}

export function Setup({ step, choices, onChange, onNext }: SetupProps) {
  const Step = [NameStep, ReadingStep, ReciterStep, PageStep][step - 1];
  return (
    <form className="welcome-setup" data-step={step} onSubmit={(event) => { event.preventDefault(); onNext(); }}>
      <Step choices={choices} onChange={onChange} />
      <div className="welcome-setup__footer">
        {step === 2 && <p>Change it any time with Aa while you read.</p>}
        <button type="submit" className="btn btn--primary btn--block welcome-setup__continue">Continue</button>
      </div>
    </form>
  );
}
