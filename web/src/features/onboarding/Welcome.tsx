import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLocation } from 'wouter';
import { useSetPrefs } from '@core/hooks';
import type { Prefs } from '@core/types';
import { useResolvedPage } from '@components/pagePreference';
import { useOverlay } from '@components/overlays';
import { Back } from '@ds/icons';
import { Arrival, WelcomeMark } from './Arrival';
import { prefetchArabicNames } from './arabicName';
import { Threshold } from './Finish';
import { Setup } from './Setup';
import { Tour } from './Tour';
import {
  changedChoices, completeWelcome, createDraft, landingPath, landingState, readDraft,
  skipChoice, writeDraft, type SetupStep, type WelcomeChoices,
  type WelcomeStep,
} from './model';
import './welcome.css';

function isSetup(step: WelcomeStep): step is SetupStep {
  return step >= 1 && step <= 4;
}

export function Welcome({ prefs, signedIn, accountKey }: { prefs: Prefs; signedIn: boolean; accountKey: string }) {
  const [, nav] = useLocation();
  const [draft, setDraft] = useState(() => {
    const restored = readDraft();
    return restored?.accountKey === accountKey ? restored : createDraft(prefs, accountKey);
  });
  const overlay = useOverlay((s) => s.overlay);
  const open = useOverlay((s) => s.open);
  const save = useSetPrefs();
  const inFlight = useRef(false);
  const active = useRef(false);
  const body = useRef<HTMLDivElement>(null);
  const { step, choices } = draft;
  const page = useResolvedPage(choices);

  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  useLayoutEffect(() => { writeDraft(draft); }, [draft]);
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
    if (step === 0) return;
    const heading = body.current?.querySelector<HTMLElement>('h1, h2');
    if (heading) {
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    }
  }, [step]);

  const stepTo = (next: WelcomeStep) => setDraft((current) => ({ ...current, step: next }));
  const update = (patch: Partial<WelcomeChoices>) => setDraft((current) => ({
    ...current, choices: { ...current.choices, ...patch },
  }));
  const leaveSetup = (currentStep: SetupStep, skip = false) => {
    setDraft((current) => ({
      ...current,
      choices: skip ? skipChoice(current, currentStep) : current.choices,
      completed: Math.max(current.completed, currentStep),
      step: current.editing ? 8 : (currentStep + 1) as WelcomeStep,
      editing: undefined,
      beforeEdit: undefined,
    }));
  };
  const back = () => {
    if (draft.editing) {
      setDraft((current) => ({
        ...current, choices: current.beforeEdit ?? current.choices, step: 8,
        editing: undefined, beforeEdit: undefined,
      }));
    } else if (step > 0) stepTo((step - 1) as WelcomeStep);
  };
  const skip = () => {
    if (isSetup(step)) leaveSetup(step, true);
    else stepTo(8);
  };
  const edit = (target: SetupStep) => {
    if (inFlight.current) return;
    save.reset();
    setDraft((current) => ({ ...current, step: target, editing: target, beforeEdit: current.choices }));
  };
  const finish = async (commit: boolean) => {
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      const patch = changedChoices(draft);
      if (commit && Object.keys(patch).length) await save.mutateAsync(patch);
      if (!active.current) return;
      completeWelcome();
      nav(landingPath, { replace: true, state: landingState });
    } catch {
      // The threshold stays open and exposes retry or continuing with saved preferences.
    } finally {
      inFlight.current = false;
    }
  };

  return (
    <main className="first-run" data-page={page} data-welcome-step={step}>
      {step === 0 ? (
        <Arrival
          signedIn={signedIn}
          settle={overlay?.type === 'signin'}
          onComeIn={() => { prefetchArabicNames(); stepTo(1); }}
          onSignIn={() => open({ type: 'signin', welcome: true })}
        />
      ) : (
        <>
          {step < 8 && (
            <header className="first-run__header">
              <button type="button" className="icon-btn" aria-label="Back" onClick={back}><Back /></button>
              <div className="first-run__progress" role="img" aria-label={`${draft.completed} of 4 setup choices complete`}>
                <WelcomeMark filled={draft.completed} />
              </div>
              <button type="button" className="first-run__skip" onClick={skip}>
                {isSetup(step) ? 'Skip' : 'Skip the tour'}
              </button>
            </header>
          )}
          <div key={step} ref={body} className={step === 8 ? 'first-run__threshold' : 'first-run__body'}>
            {isSetup(step) ? (
              <Setup step={step} choices={choices} onChange={update} onNext={() => leaveSetup(step)} />
            ) : step === 8 ? (
              <Threshold choices={choices} onEdit={edit} pending={save.isPending}
                error={save.isError ? 'Your choices could not be saved.' : null}
                onContinue={() => void finish(true)} onContinueWithoutSaving={() => void finish(false)} />
            ) : (
              <Tour card={step} onBack={back} onSkip={skip} onNext={() => stepTo((step + 1) as WelcomeStep)} />
            )}
          </div>
        </>
      )}
    </main>
  );
}
