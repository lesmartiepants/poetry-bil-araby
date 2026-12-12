import { RECITATION_SOURCES, type PageColour, type Prefs, type RecitationSource } from '../types';
import { DEFAULT_VOICE, VOICES } from '../voices';

export const DEFAULT_PREFS: Prefs = {
  page: 'night',
  autoPage: false,
  font: 'amiri',
  textSize: 3,
  vowelMarks: true,
  under: 'english',
  voice: DEFAULT_VOICE,
  feelings: [],
  learnFromKeeps: true,
  classicalModern: 0.3,
  difficulty: 'any',
  length: 'any',
  tapWord: true,
  silentMode: true,
  pauseLines: false,
  recitationSource: 'auto',
};

/** Your settings = the defaults with your choices on top; unknown keys are dropped. */
export function mergePrefs(defaults: Prefs, mine: Partial<Prefs> | null | undefined): Prefs {
  const out = { ...defaults };
  if (!mine) return out;
  for (const k of Object.keys(defaults) as (keyof Prefs)[]) {
    const v = mine[k];
    if (k === 'recitationSource' && !RECITATION_SOURCES.includes(v as RecitationSource)) continue;
    if (k === 'voice' && !VOICES.some(({ name }) => name === v)) continue;
    if (v !== undefined && v !== null && typeof v === typeof defaults[k]) (out as Record<string, unknown>)[k] = v;
  }
  if (mine.displayName) out.displayName = mine.displayName;
  return out;
}

export function resolvePage(choices: Pick<Prefs, 'page' | 'autoPage'>, now = new Date()): PageColour {
  if (!choices.autoPage) return choices.page;
  const hour = now.getHours();
  return hour >= 6 && hour < 18 ? 'parchment' : 'night';
}
