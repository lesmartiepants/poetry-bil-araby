import { useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';
import './selection.css';

function textWidth(element: HTMLElement) {
  const text = document.createRange();
  text.selectNodeContents(element);
  return Math.ceil(text.getBoundingClientRect().width);
}

function setPosition(el: HTMLElement, x: number, width: number) {
  el.style.setProperty('--selection-x', `${x}px`);
  el.style.setProperty('--selection-width', `${width}px`);
}

/** The pill and its contrasting foreground share the same animated geometry. */
export function useSlidingSelection<T extends HTMLElement>(selected: number, fitLabel = false) {
  const ref = useRef<T>(null);
  const last = useRef(-1);

  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    const buttons = [...root.querySelectorAll<HTMLElement>('[data-selection-item]')];
    const ink = [...root.querySelectorAll<HTMLElement>('[data-selection-ink]')];
    const pinnedLabel = root.querySelector<HTMLElement>('[data-selection-label]');
    const previous = last.current;
    const far = Math.abs(selected - previous) > 1;
    const step = far ? 'far' : 'near';
    const entering = previous < 0 || selected < 0;
    root.style.setProperty('--selection-duration', entering ? '0ms' : `var(--motion-${fitLabel ? 'tab' : 'lens'}-${step})`);
    root.style.setProperty('--selection-item-duration', entering ? '0ms' : `var(--motion-tab-icon-${step})`);
    ink.forEach((item, index) => {
      item.toggleAttribute('data-selected', index === selected);
      if (previous !== selected) item.toggleAttribute('data-departing', index === previous && selected >= 0);
    });
    last.current = selected;

    const layout = () => {
      if (fitLabel) {
        const style = getComputedStyle(root);
        const inset = parseFloat(style.paddingLeft);
        const available = root.clientWidth - inset - parseFloat(style.paddingRight);
        const resting = parseFloat(style.getPropertyValue('--selection-rest-width'));
        const label = buttons[selected]?.querySelector<HTMLElement>('.selection__label');
        const activeWidth = label ? Math.min(available / 2, textWidth(label) + resting + 2) : resting;
        const gaps = Math.max(1, buttons.length - 1);
        const otherWidth = Math.min(resting, (available - activeWidth) / gaps);
        const gap = Math.max(0, (available - activeWidth) / gaps - otherWidth);
        let left = inset;
        buttons.forEach((button, index) => {
          const width = index === selected ? activeWidth : otherWidth;
          setPosition(button, left, width);
          if (ink[index]) setPosition(ink[index], left, width);
          if (index === selected && label && pinnedLabel) {
            const svg = button.querySelector('svg');
            const icon = svg ? parseFloat(getComputedStyle(svg).width) : 0;
            const labelWidth = Math.min(textWidth(label), width - icon - 12);
            button.style.setProperty('--selection-label-width', `${labelWidth}px`);
            ink[index]?.style.setProperty('--selection-label-width', `${labelWidth}px`);
            setPosition(root, left, width);
            pinnedLabel.style.setProperty('--selection-label-x', `${left + (width + icon + 8 - labelWidth) / 2}px`);
          }
          left += width + gap;
        });
      } else {
        const item = buttons[selected];
        if (item) {
          const width = (root.clientWidth - 8) / buttons.length;
          setPosition(root, 4 + width * selected, width);
        }
      }
      if (!root.hasAttribute('data-selection-ready')) {
        root.getBoundingClientRect();
        root.setAttribute('data-selection-ready', '');
      }
    };
    layout();
    const observer = new ResizeObserver(layout);
    observer.observe(root);
    let active = true;
    void document.fonts.ready.then(() => { if (active) layout(); });
    return () => {
      active = false;
      observer.disconnect();
    };
  }, [selected, fitLabel]);

  return ref;
}

export function SelectionInk({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <>
      <span className="selection__thumb" aria-hidden />
      <div className="selection__ink" aria-hidden>
        {children}
        {label && <span className="selection__pinned" data-selection-label>{label}</span>}
      </div>
    </>
  );
}

/** Keep focus and selection together in a radio group. */
export function moveRadioChoice(event: KeyboardEvent<HTMLDivElement>) {
  const steps: Record<string, number> = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 };
  const step = steps[event.key];
  const focused = (event.target as HTMLElement).closest('button[role="radio"]');
  if (!focused || (step === undefined && event.key !== 'Home' && event.key !== 'End')) return;
  const radios = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button[role="radio"]')];
  const index = radios.indexOf(focused as HTMLButtonElement);
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? radios.length - 1 : (index + step + radios.length) % radios.length;
  event.preventDefault();
  radios[next]?.focus();
  radios[next]?.click();
}
