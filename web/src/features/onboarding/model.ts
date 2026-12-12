import type { PageColour, Prefs } from '@core/types';
import { writeJSON } from '@core/storage';
export { resolvePage } from '@core/logic/prefs';

export interface WelcomeChoices {
  displayName: string;
  under: Prefs['under'];
  vowelMarks: boolean;
  voice: string;
  page: PageColour;
  autoPage: boolean;
}

export type SetupStep = 1 | 2 | 3 | 4;
export type WelcomeStep = 0 | SetupStep | 5 | 6 | 7 | 8;

const draftKey = 'pba.first-run';
export const landingPath = '/welcome/first-poem';
export const landingState = { firstRunLanding: true };
const setupKeys = [
  ['displayName'],
  ['under', 'vowelMarks'],
  ['voice'],
  ['page', 'autoPage'],
] as const;

export interface WelcomeDraft {
  step: WelcomeStep;
  choices: WelcomeChoices;
  initial: WelcomeChoices;
  completed: number;
  editing?: SetupStep;
  beforeEdit?: WelcomeChoices;
  accountKey: string;
}

export function createDraft(prefs: Prefs, accountKey: string): WelcomeDraft {
  const initial = {
    displayName: prefs.displayName ?? '',
    under: prefs.under,
    vowelMarks: prefs.vowelMarks,
    voice: prefs.voice,
    page: prefs.page,
    autoPage: prefs.autoPage ?? false,
  };
  return { step: 0, choices: { ...initial }, initial, completed: 0, accountKey };
}

export function skipChoice(draft: WelcomeDraft, step: SetupStep) {
  const choices = { ...draft.choices };
  for (const key of setupKeys[step - 1]) {
    Object.assign(choices, { [key]: (draft.beforeEdit ?? draft.initial)[key] });
  }
  return choices;
}

export function changedChoices({ choices, initial }: WelcomeDraft): Partial<Prefs> {
  const next = { ...choices, displayName: choices.displayName.trim() };
  return Object.fromEntries(
    (Object.keys(next) as (keyof WelcomeChoices)[])
      .filter((key) => next[key] !== initial[key])
      .map((key) => [key, next[key]])
  );
}

export function readDraft(): WelcomeDraft | null {
  try {
    const data = sessionStorage.getItem(draftKey);
    return data ? JSON.parse(data) as WelcomeDraft : null;
  } catch {
    return null;
  }
}

export function writeDraft(value: WelcomeDraft | null) {
  try {
    if (value) sessionStorage.setItem(draftKey, JSON.stringify(value));
    else sessionStorage.removeItem(draftKey);
  } catch {
    // The mounted welcome remains usable with ephemeral state.
  }
}

export function completeWelcome() {
  writeJSON('welcomed', true);
  writeDraft(null);
}

export const welcomeReciterNames = {
  Orus: { en: 'Zayd', ar: 'زيد' },
  Sulafat: { en: 'Widad', ar: 'وداد' },
} as const;
