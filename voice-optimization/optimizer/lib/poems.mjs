// Poem loading. Poem 86021 is the audition poem (audition-2026-11-25/poem.json); the rest come from
// audition-2026-11-25/more/poems.json. Reports any id that is missing.
import fs from 'node:fs';
import path from 'node:path';
import { VO_DIR, TRAIN_POEMS, HELDOUT_POEM } from './config.mjs';

const ORIG = path.join(VO_DIR, 'audition-2026-11-25');

/** Poems from a round poems file ({poems:[{id,title,lines,mood,moodGroup,...}]}), keyed by id. */
export function loadPoemsFile(file) {
  const j = JSON.parse(fs.readFileSync(file, 'utf8'));
  return Object.fromEntries((j.poems || j).map((p) => [String(p.id), { ...p, id: String(p.id) }]));
}

export function loadPoems(ids = [...TRAIN_POEMS, HELDOUT_POEM]) {
  const out = {};
  const audition = JSON.parse(fs.readFileSync(path.join(ORIG, 'poem.json'), 'utf8'));
  out['86021'] = { id: '86021', title: audition.title, lines: audition.lines };
  for (const e of JSON.parse(fs.readFileSync(path.join(ORIG, 'more', 'poems.json'), 'utf8'))) {
    out[String(e.id)] = { id: String(e.id), title: e.title, lines: e.lines };
  }
  const missing = ids.filter((id) => !out[id]?.lines?.length);
  return { poems: Object.fromEntries(ids.filter((i) => !missing.includes(i)).map((i) => [i, out[i]])), missing };
}

/** Arabic letters only (U+0621..U+064A), the basis of the expected-duration estimate. */
export const arabicLetters = (lines) => (lines.join('').match(/[ء-ي]/g) || []).length;
