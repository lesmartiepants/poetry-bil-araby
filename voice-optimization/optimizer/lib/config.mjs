// Shared constants for the optimizer loop. No secrets here; the key comes from the environment.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const OPT_DIR = path.resolve(here, '..');
export const VO_DIR = path.resolve(OPT_DIR, '..'); // voice-optimization/ in whichever copy of the repo runs this
// Audio, manifests and the budget counter live in the MAIN copy (gitignored), whichever worktree runs the loop.
export const MAIN_VO = process.env.OPT_MAIN_VO || '/Users/siraj/github/poetry-bil-araby/voice-optimization';
export const RUNS = process.env.OPT_RUNS || path.join(MAIN_VO, 'optimizer', 'runs');
export const BUDGET_FILE = path.join(RUNS, 'budget.json');

export const API = 'https://generativelanguage.googleapis.com/v1beta';
export const LIVE_WS =
  'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';
export const STT_MODEL = 'gemini-2.5-flash';
export const TRACKS = {
  A: { models: ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts'] },
  B: { models: ['gemini-3.8-live'] },
};
export const TRAIN_POEMS = ['86021', '85909', '69720', '46151'];
export const HELDOUT_POEM = '85954';
export const VOICES = ['Orus', 'Zephyr', 'Enceladus'];
export const DAILY_CEILING = Number(process.env.VOICE_DAILY_CEILING) || 80; // per model per day; override per run with VOICE_DAILY_CEILING
export const DEFAULT_MAX_CALLS = 20;
export const SECONDS_PER_LETTER_DIV = 3.5; // Arabic letters / 3.5 = expected seconds
export const LEN_MIN = 0.4;
export const LEN_MAX = 2.2;
export const TAKES_PER_POEM = 2;
export const POEMS_PER_ROUND = 2;
