import { useLayoutEffect, useRef } from 'react';
import type { UnderArabic } from '@core/types';
import { stripMarks } from '@core/logic/arabic';
import { moveRadioChoice, SelectionInk, useSlidingSelection } from '@ds/selection';

const choices = [
  { value: 'nothing', en: 'Arabic', ar: 'عربي', description: 'The poem as it was written. For fluent readers.' },
  { value: 'english', en: '+ English', ar: 'مع الترجمة', description: 'English under every line. Most people read this way.' },
  { value: 'sounds', en: '+ Sounds', ar: 'مع النطق', description: 'How it sounds in Latin letters, then what it means.' },
] as const;

export function ReadingLens({ value, onChange, label, description = false }: {
  value: UnderArabic; onChange: (value: UnderArabic) => void; label: string; description?: boolean;
}) {
  const selected = choices.findIndex(choice => choice.value === value);
  const ref = useSlidingSelection<HTMLDivElement>(selected);
  return (
    <>
      <div ref={ref} className="selection selection--equal" role="radiogroup" aria-label={label} onKeyDown={moveRadioChoice}>
        <SelectionInk>
          {choices.map(({ value, en, ar }) => <span key={value} data-selection-ink>{en}<span lang="ar" dir="rtl">{ar}</span></span>)}
        </SelectionInk>
        {choices.map(({ value: option, en, ar }) => (
          <button key={option} type="button" role="radio" aria-checked={option === value} tabIndex={option === value ? 0 : -1}
            data-selection-item onClick={() => onChange(option)}>
            {en}<span lang="ar" dir="rtl">{ar}</span>
          </button>
        ))}
      </div>
      {description && <p className="reading-lens__description" key={value}>{choices[selected]?.description}</p>}
    </>
  );
}

const sample = [
  { ar: 'وَما حُبُّ الدِيارِ شَغَفنَ قَلبي', sounds: 'wa-mā ḥubbu d-diyāri shaghafna qalbī', en: 'It is not love of the dwellings that took my heart,' },
  { ar: 'وَلَكِن حُبُّ مَن سَكَنَ الدِيارا', sounds: 'wa-lākin ḥubbu man sakana d-diyārā', en: 'but love of the one who lived in them.' },
];

function PreviewLayer({ text, visible, sounds }: { text: string; visible: boolean; sounds?: boolean }) {
  return (
    <div className={sounds ? 'reading-preview__layer reading-preview__layer--sounds' : 'reading-preview__layer'}>
      <div data-visible={visible} aria-hidden={!visible}><span>{text}</span></div>
    </div>
  );
}

export function ReadingPreview({ under, vowelMarks, compact = false }: {
  under: UnderArabic; vowelMarks: boolean; compact?: boolean;
}) {
  const verse = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const stage = verse.current!;
    const lines = Array.from(stage.querySelectorAll<HTMLElement>('.reading-preview__line'));
    const slots = lines.map(line => line.querySelector<HTMLElement>('.reading-preview__slot')!);
    const ink = lines.map(line => line.querySelector<HTMLElement>('.reading-preview__ink')!);

    const alignInk = () => {
      const origin = stage.getBoundingClientRect().top + stage.clientTop;
      const positions = slots.map(slot => slot.getBoundingClientRect().top - origin);
      ink.forEach((line, index) => {
        // Move the shaped Arabic line as one layer so its marks stay attached in WebKit.
        line.style.transform = `translate3d(0, ${positions[index]}px, 0)`;
      });
    };
    const observer = new ResizeObserver(alignInk);
    observer.observe(stage);
    lines.forEach(line => observer.observe(line));
    alignInk();
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={verse} className={compact ? 'reading-preview reading-preview--compact' : 'reading-preview'} aria-label="Reading preview">
      {(compact ? sample.slice(0, 1) : sample).map(line => (
        <div className="reading-preview__line" key={line.ar}>
          <div className="reading-preview__slot" lang="ar" dir="rtl" aria-hidden>{line.ar}</div>
          <p className="reading-preview__ink" lang="ar" dir="rtl">{vowelMarks ? line.ar : stripMarks(line.ar)}</p>
          <PreviewLayer text={line.sounds} visible={under === 'sounds'} sounds />
          <PreviewLayer text={line.en} visible={under !== 'nothing'} />
        </div>
      ))}
    </div>
  );
}
