// Design-system primitives. They know nothing about poetry.
import { useEffect, useRef, type ReactNode, type RefObject } from 'react';
import { Back, Mark } from './icons';
import { useDismissable } from './dismissable';

export function Header({ onBack, right, label = 'Back' }: { onBack?: () => void; right?: ReactNode; label?: string }) {
  return (
    <header className="hdr">
      {onBack ? <button className="icon-btn" aria-label={label} onClick={onBack}><Back /></button> : <span className="hdr__spacer" />}
      {right ?? <span className="hdr__spacer" />}
    </header>
  );
}

/** `bare` drops the side padding, for titles inside an already padded column. */
export function TitleRow({ en, ar, bare }: { en: string; ar?: string; bare?: boolean }) {
  return (
    <div className="title-row" style={bare ? { padding: 0 } : undefined}>
      <h1 className="t-title">{en}</h1>
      {ar && <span lang="ar" className="t-title-ar">{ar}</span>}
    </div>
  );
}

export function SectionLabel({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="row between" style={{ alignItems: 'baseline' }}>
      <p className="t-eyebrow t-eyebrow--accent">{children}</p>
      {action}
    </div>
  );
}

/** Drag down from the handle (or the top of the sheet) to dismiss: past 80px or a quick flick closes, else it springs back. */
function useDragToDismiss(onClose: () => void) {
  const sheet = useRef<HTMLElement>(null);
  const drag = useRef<{ y: number; t: number; dy: number } | null>(null);
  const move = (dy: number) => { if (sheet.current) sheet.current.style.transform = `translateX(-50%) translateY(${dy}px)`; };
  const end = (cancel = false) => {
    const d = drag.current;
    drag.current = null;
    const el = sheet.current;
    if (!d || !el) return;
    const fast = d.dy / Math.max(1, performance.now() - d.t) > 0.6;
    if (!cancel && (d.dy > 80 || (fast && d.dy > 20))) { onClose(); return; }
    el.style.transition = 'transform 180ms ease';
    move(0);
    window.setTimeout(() => { if (sheet.current) { sheet.current.style.transition = ''; sheet.current.style.transform = ''; } }, 200);
  };
  const grip = {
    onPointerDown: (e: React.PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      drag.current = { y: e.clientY, t: performance.now(), dy: 0 };
      if (sheet.current) sheet.current.style.transition = '';
      e.currentTarget.setPointerCapture?.(e.pointerId);
    },
    onPointerMove: (e: React.PointerEvent) => {
      const d = drag.current;
      if (!d) return;
      d.dy = Math.max(0, e.clientY - d.y);
      move(d.dy);
    },
    onPointerUp: () => end(),
    onPointerCancel: () => end(true),
  };
  return { sheet, grip };
}

/** Mounts the shared overlay behaviour (back closes, Escape, focus return) for a menu or screen that is not a Sheet. */
export function Dismiss({ onClose, scrollLock = false }: { onClose: () => void; scrollLock?: boolean }) {
  useDismissable(onClose, { scrollLock });
  return null;
}

export function Sheet({ label, onClose, children, height }: { label: string; onClose: () => void; children: ReactNode; height?: number }) {
  useDismissable(onClose);
  const { sheet, grip } = useDragToDismiss(onClose);
  useEffect(() => { sheet.current?.focus(); }, [sheet]);
  return (
    <>
      <div className="scrim" onClick={onClose} data-testid="scrim" />
      <section role="dialog" aria-modal="true" aria-label={label} className="sheet" ref={sheet} tabIndex={-1} style={height ? { minHeight: height } : undefined}>
        <div className="sheet__grip" data-testid="sheet-handle" {...grip}><div className="sheet__handle" aria-hidden /></div>
        {children}
      </section>
    </>
  );
}

/** A contextual action beside its anchor button. The parent positions both. */
export function WalkthroughHint({ anchor, align, children, onAction, onDismiss }: {
  anchor: RefObject<HTMLButtonElement>; align?: 'start'; children: ReactNode;
  onAction: () => void; onDismiss: () => void;
}) {
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const onOutsidePointer = (event: PointerEvent) => {
      if (!(event.target instanceof Node)) return;
      if (!button.current?.contains(event.target) && !anchor.current?.contains(event.target)) onDismiss();
    };
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (document.activeElement === button.current) anchor.current?.focus({ preventScroll: true });
      onDismiss();
    };
    document.addEventListener('pointerdown', onOutsidePointer, true);
    document.addEventListener('keydown', onEscape);
    return () => {
      document.removeEventListener('pointerdown', onOutsidePointer, true);
      document.removeEventListener('keydown', onEscape);
    };
  }, [anchor, onDismiss]);

  return (
    <button ref={button} type="button" className="walkthrough-hint" data-align={align} onClick={() => {
      anchor.current?.focus({ preventScroll: true });
      onAction();
    }}>{children}</button>
  );
}

export function Toast({ children, action, onAction, undo, alert, mark }: {
  children: ReactNode; action?: string; onAction?: () => void; undo?: () => void; alert?: boolean; mark?: boolean;
}) {
  return (
    <div className="toast" role={alert ? 'alert' : 'status'}>
      {alert && <span className="toast__icon" aria-hidden>!</span>}
      {mark && <Mark size={22} colour="#4A1620" />}
      <span style={{ flex: 1 }}>{children}</span>
      {undo && <button className="toast__action" onClick={undo}>UNDO</button>}
      {action && <button className={`toast__action${undo ? ' toast__action--outline' : ''}`} onClick={onAction}>{action}</button>}
    </div>
  );
}

export function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return <button role="switch" aria-checked={on} aria-label={label} className="switch" onClick={() => onChange(!on)} />;
}

/** Settings choices are separate boxes; `pill` is the two-way switch between views (Hub / Poems). */
export function Segmented<T extends string | number>({ label, value, options, onChange, tall, pill }: {
  label: string; value: T; options: readonly { value: T; label: ReactNode }[]; onChange: (v: T) => void; tall?: boolean; pill?: boolean;
}) {
  return (
    <div role="radiogroup" aria-label={label} className={`seg${tall ? ' seg--tall' : ''}${pill ? ' seg--pill' : ''}`}>
      {options.map((o) => (
        <button key={String(o.value)} role="radio" aria-checked={o.value === value} className="seg__opt" onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  );
}

export function MarginNote({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <button className="margin-note" aria-label={`${message} Try again`} aria-live="polite" onClick={onRetry}>
      <span aria-hidden>{message} <span className="margin-note__action">Try again</span></span>
    </button>
  );
}

export function FullAreaError({ title, body, action, onAction }: { title: string; body: string; action?: string; onAction?: () => void }) {
  return (
    <div className="full-error" role="alert">
      <h2 className="t-title" style={{ fontSize: 26 }}>{title}</h2>
      <p className="t-body">{body}</p>
      {action && <button className="btn" onClick={onAction}>{action}</button>}
    </div>
  );
}

export function Skeleton({ lines = 3, width = ['90%', '70%', '80%'] }: { lines?: number; width?: string[] }) {
  return (
    <div className="stack gap-12" aria-busy="true" aria-label="Loading">
      {Array.from({ length: lines }, (_, i) => <span key={i} className="skel" style={{ width: width[i % width.length] }} />)}
    </div>
  );
}

/** What a screen needs from a query to tell loading from failed. */
type Q = { isError: boolean; data?: unknown; refetch: () => unknown };
const failedOf = (of: Q | readonly Q[]) => (Array.isArray(of) ? (of as readonly Q[]) : [of as Q]).filter((q) => q.isError && q.data === undefined);
const retryAll = (qs: readonly Q[]) => () => { qs.forEach((q) => q.refetch()); };

/** The one loading state: a skeleton while data is on its way, a plain message with "Try again" when it failed. */
export function Pending({ of, lines = 4, width }: { of: Q | readonly Q[]; lines?: number; width?: string[] }) {
  const failed = failedOf(of);
  if (failed.length) return <FullAreaError title="This didn’t load" body="Check your connection, then try again." action="Try again" onAction={retryAll(failed)} />;
  return <Skeleton lines={lines} width={width} />;
}

/** For a screen that shows several queries: nothing while they are fine, one quiet note with "Try again" when any failed. */
export function LoadNote({ of, message = 'Some of this didn’t load.' }: { of: readonly Q[]; message?: string }) {
  const failed = failedOf(of);
  return failed.length ? <MarginNote message={message} onRetry={retryAll(failed)} /> : null;
}

export function GroupCard({ children }: { children: ReactNode }) {
  return <div className="card">{children}</div>;
}

export function Coming({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return (
    <div className="coming">
      <h2 className="t-title" style={{ fontSize: 26 }}>{title}</h2>
      <p className="t-body">{body}</p>
      {action}
    </div>
  );
}

/** A range with the mock's track: gold up to the thumb, quiet after it. */
export function Slider({ label, value, min, max, step = 1, onChange, valueText }: {
  label: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void; valueText?: string;
}) {
  const fill = `${((value - min) / (max - min)) * 100}%`;
  return (
    <input className="slider" type="range" min={min} max={max} step={step} value={value} aria-label={label} aria-valuetext={valueText}
      style={{ ['--fill' as string]: fill }} onChange={(e) => onChange(Number(e.target.value))} />
  );
}
