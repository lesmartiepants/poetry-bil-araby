// Per-model daily call counter. Every HTTP attempt (including retries) and every Live session counts.
import fs from 'node:fs';
import path from 'node:path';
import { BUDGET_FILE, DAILY_CEILING } from './config.mjs';

export class CapReached extends Error {}
const today = () => new Date().toLocaleDateString('en-CA'); // local YYYY-MM-DD

function read() {
  try {
    return JSON.parse(fs.readFileSync(BUDGET_FILE, 'utf8'));
  } catch {
    return {};
  }
}
export function used(model) {
  return read()[today()]?.[model] || 0;
}
export const remainingToday = (model) => DAILY_CEILING - used(model);

/**
 * Count one call BEFORE it is made. Throws CapReached when the daily ceiling (per model) or the
 * per-run --max-calls cap (generation calls only, not STT) is hit.
 * run = { max, tts, sttModel }
 */
export function spend(model, run) {
  const isStt = run && model === run.sttModel;
  const b = read();
  const d = (b[today()] ||= {});
  if ((d[model] || 0) >= DAILY_CEILING) throw new CapReached(`daily ceiling ${DAILY_CEILING} reached for ${model}`);
  if (run && !isStt && run.max != null && run.tts >= run.max) throw new CapReached(`--max-calls ${run.max} reached`);
  d[model] = (d[model] || 0) + 1;
  if (run && !isStt) run.tts += 1;
  fs.mkdirSync(path.dirname(BUDGET_FILE), { recursive: true });
  fs.writeFileSync(BUDGET_FILE, JSON.stringify(b, null, 2));
}
