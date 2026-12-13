#!/usr/bin/env node
// "Not worse" check for core/logic/cueFill.ts, on real stored word cues (SELECT-only export, rows.json as in
// pipelines/word_alignment/align-long.mjs): delete a share of the word cues at random, then compare
//   (a) today: the deleted word never glows and the previous word is held,
//   (b) fillWordStarts: the deleted word's start is inferred,
// against the true cues. Needs Node >= 22.18 (runs the .ts file as is).
//   node web/scripts/cue-fill-eval.mjs <rows.json> [--seeds 5]
import { readFileSync } from 'node:fs';
import process from 'node:process';
import { fillWordStarts } from '../core/logic/cueFill.ts';

const [file] = process.argv.slice(2);
const seeds = Number(process.argv.includes('--seeds') ? process.argv[process.argv.indexOf('--seeds') + 1] : 5);
const rows = JSON.parse(readFileSync(file, 'utf8')).filter((r) => r.alignment?.wordStarts?.length);
const pct = (a, q) => (a.length ? a.toSorted((x, y) => x - y)[Math.min(a.length - 1, Math.floor(q * a.length))] : NaN);
const rng = (seed) => { let x = seed * 2654435761 % 2147483647 || 1; return () => (x = (x * 48271) % 2147483647) / 2147483647; };

// The reader's rule (engine.ts wordAt): the last word whose start has passed; null starts are skipped.
const wordAt = (starts, t) => starts.reduce((w, s, i) => (s !== null && s <= t ? i : w), -1);
const lineAt = (starts, t) => starts.reduce((acc, s, i) => (s <= t ? i : acc), 0);

function deleteSome(starts, share, rand) {
  const flat = starts.flat().length;
  const target = Math.round(share * flat);
  const gone = starts.map((l) => l.map(() => false));
  const where = starts.flatMap((l, i) => l.map((_, j) => [i, j]));
  let count = 0;
  // Always include the first and last word of some lines, and runs of 1-3 consecutive words.
  while (count < target) {
    const [i, j] = rand() < 0.15 ? [Math.floor(rand() * starts.length), rand() < 0.5 ? 0 : -1] : where[Math.floor(rand() * where.length)];
    const run = rand() < 0.4 ? 1 : rand() < 0.5 ? 2 : 3;
    const from = j < 0 ? starts[i].length - run : j;
    for (let k = 0; k < run; k++) {
      const jj = from + k;
      if (jj >= 0 && jj < starts[i].length && !gone[i][jj] && count < target) { gone[i][jj] = true; count++; }
    }
  }
  return gone;
}

const out = [];
for (const share of [0.05, 0.1, 0.2]) {
  const errB = [];
  const lost = [];      // (a) time the deleted word is not glowing: its whole duration
  let deleted = 0, glowB = 0, changedKnown = 0, knownTotal = 0;
  let onRightA = 0, onRightB = 0, total = 0, delRightA = 0, delRightB = 0, delTotal = 0;
  for (const row of rows) {
    const truth = row.alignment.wordStarts;
    const lineStarts = row.alignment.lineStarts;
    for (let seed = 1; seed <= seeds; seed++) {
      const rand = rng(seed * 1000 + Math.round(share * 100) + Number(row.poemId) % 997);
      const gone = deleteSome(truth, share, rand);
      const cues = truth.map((l, i) => l.map((t, j) => (gone[i][j] ? null : t)));
      const filled = fillWordStarts(cues, row.lines, lineStarts, row.duration);
      truth.forEach((l, i) => l.forEach((t, j) => {
        if (gone[i][j]) {
          deleted++;
          const next = l[j + 1] ?? lineStarts[i + 1] ?? row.duration;
          lost.push(next - t);
          if (filled[i][j] !== null) { glowB++; errB.push(Math.abs(filled[i][j] - t)); }
        } else {
          knownTotal++;
          if (!Object.is(filled[i][j], t)) changedKnown++;
        }
      }));
      // Sample the take every 20 ms: which word does the reader highlight, against which word is truly being said?
      for (let t = 0; t < row.duration; t += 0.02) {
        const line = lineAt(lineStarts, t);
        const trueWord = wordAt(truth[line], t);
        if (trueWord < 0) continue;
        const a = wordAt(cues[line], t) === trueWord;
        const b = wordAt(filled[line], t) === trueWord;
        total++; onRightA += a; onRightB += b;
        if (gone[line][trueWord]) { delTotal++; delRightA += a; delRightB += b; }
      }
    }
  }
  out.push({
    deleted_pct: share * 100,
    rows: rows.length, seeds, deleted_words: deleted,
    a_today_glows_pct: 0,
    b_fill_glows_pct: +((100 * glowB) / deleted).toFixed(1),
    a_today_missed_glow_ms_median: Math.round(pct(lost, 0.5) * 1000),
    a_today_missed_glow_ms_p90: Math.round(pct(lost, 0.9) * 1000),
    b_fill_abs_error_ms_median: Math.round(pct(errB, 0.5) * 1000),
    b_fill_abs_error_ms_p90: Math.round(pct(errB, 0.9) * 1000),
    time_on_deleted_word_right_pct_a: +((100 * delRightA) / delTotal).toFixed(1),
    time_on_deleted_word_right_pct_b: +((100 * delRightB) / delTotal).toFixed(1),
    time_on_right_word_all_pct_a: +((100 * onRightA) / total).toFixed(1),
    time_on_right_word_all_pct_b: +((100 * onRightB) / total).toFixed(1),
    known_cues_changed: `${changedKnown} of ${knownTotal}`,
  });
}
console.log(JSON.stringify(out, null, 1));
