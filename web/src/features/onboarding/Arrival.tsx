import { useEffect, useId, useRef, useState, type CSSProperties } from 'react';
import { MARK_RING_PAIRS } from '@ds/icons';

const verse = ['عَلى', 'هَذِهِ', 'الأَرضِ', 'ما', 'يَستَحِقُّ', 'الحَياةْ'];

export function WelcomeMark({ filled = 4, arrival = false }: { filled?: number; arrival?: boolean }) {
  return (
    <svg className="first-run-mark" viewBox="0 0 120 120" aria-hidden="true">
      {MARK_RING_PAIRS.map(([square, diamond, width], index) => (
        <g key={square} style={{ '--ring': index } as CSSProperties}>
          {!arrival && <path className="first-run-mark__guide" d={square + ' ' + diamond} strokeWidth={width * 2} />}
          {(arrival || index < filled) && [square, diamond].map((path) => (
            <path className="first-run-mark__line" key={path} pathLength={1} d={path} strokeWidth={arrival ? width : width * 2} />
          ))}
        </g>
      ))}
      {arrival && <circle className="first-run-mark__halo" cx={60} cy={60} r={8} />}
      <circle className="first-run-mark__dot" cx={60} cy={60} r={5} />
    </svg>
  );
}

export function Arrival({ onComeIn, onSignIn, signedIn, settle }: {
  onComeIn: () => void;
  onSignIn: () => void;
  signedIn: boolean;
  settle: boolean;
}) {
  const id = useId();
  const [fast, setFast] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [showActions, setShowActions] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const leave = useRef<number>();

  useEffect(() => {
    const timer = window.setTimeout(() => setShowActions(true), 4500);
    return () => {
      window.clearTimeout(timer);
      window.clearTimeout(leave.current);
    };
  }, []);

  const comeIn = () => {
    if (leaving) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      onComeIn();
      return;
    }
    setLeaving(true);
    leave.current = window.setTimeout(onComeIn, 420);
  };
  const ready = fast || settle || showActions;
  return (
    <section className="welcome-arrival" data-settled={fast || settle} data-leaving={leaving} onClick={() => setFast(true)}>
      <svg className="welcome-arrival__lattice" aria-hidden="true" width="100%" height="100%">
        <defs>
          <pattern id={id} width="64" height="64" patternUnits="userSpaceOnUse">
            <path d="M16 16h32v32H16z M32 9.4 54.6 32 32 54.6 9.4 32Z" fill="none" stroke="currentColor" />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill={`url(#${id})`} />
      </svg>
      { !ready && <button type="button" className="welcome-arrival__settle" onClick={() => setFast(true)}>Show welcome actions</button> }
      <div className="welcome-arrival__brand">
        <div className="welcome-arrival__mark"><WelcomeMark arrival /></div>
        <h1><span lang="ar" dir="rtl">شعر بالعربي</span><span>poetry in Arabic</span></h1>
      </div>
      <blockquote className="welcome-arrival__verse">
        <p lang="ar" dir="rtl">{verse.map((word, index) => (
          <span key={word} style={{ '--word': index } as CSSProperties}>{word}{' '}</span>
        ))}</p>
        <p>On this earth is that which is worthy of life.</p>
        <cite><span lang="ar" dir="rtl">محمود درويش</span> · Mahmoud Darwish</cite>
      </blockquote>
      <p className="welcome-arrival__promise">Fourteen centuries of Arabic poetry.<br />Discover the Diwan, one poem a night.</p>
      <div className="welcome-arrival__actions">
        <button type="button" className="btn btn--primary btn--block" disabled={!ready || leaving} onClick={comeIn}>
          Come in <span lang="ar" dir="rtl">تفضّل</span>
        </button>
        {!signedIn && <button type="button" className="welcome-arrival__signin" disabled={!ready || leaving} onClick={onSignIn}>Been here before? Sign in</button>}
      </div>
    </section>
  );
}
