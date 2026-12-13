#!/usr/bin/env node
// Parity of the in-process aligner against the bake-off set: how far are its word starts from (a) the cues the worker
// stored (`ref`) and (b) the Python FastConformer output. Needs the model (pipelines/word_alignment/fetch-aligner-model.mjs) and the
// bake-off folder (items.json + m4a files).
//   node pipelines/word_alignment/align-parity.mjs <bakeoff-dir> [--py <dir of python outputs>] [--only id,id]
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { alignLocal } from '../../server/word-alignment-local.js';

if (process.argv.includes('--help')) {
  console.log('Usage: node pipelines/word_alignment/align-parity.mjs <work-dir> [--py PYTHON_OUTPUT] [--only ID,ID]');
  process.exit(0);
}

const [dir] = process.argv.slice(2);
const flag = (name) => process.argv[process.argv.indexOf(name) + 1];
const py = process.argv.includes('--py') ? flag('--py') : null;
const only = process.argv.includes('--only') ? flag('--only').split(',') : null;
const items = JSON.parse(readFileSync(join(dir, 'data', 'items.json'), 'utf8')).filter(
  (i) => i.file && (!only || only.includes(i.id))
);
const pct = (a, q) => a.toSorted((x, y) => x - y)[Math.min(a.length - 1, Math.floor(q * a.length))];
const stats = (e) => ({
  n: e.length,
  median_ms: Math.round(pct(e, 0.5) * 1000),
  p90_ms: Math.round(pct(e, 0.9) * 1000),
  within100: +((100 * e.filter((x) => x <= 0.1).length) / e.length).toFixed(1),
  within200: +((100 * e.filter((x) => x <= 0.2).length) / e.length).toFixed(1),
});
const vsRef = [];
const vsPy = [];
let words = 0;
let covered = 0;
let audio = 0;
let wall = 0;
let invalid = 0;
for (const item of items) {
  const t0 = Date.now();
  const cues = await alignLocal({
    audio: readFileSync(item.file),
    lines: item.lines,
    duration: item.duration,
  });
  const seconds = (Date.now() - t0) / 1000;
  audio += item.duration;
  wall += seconds;
  if (!cues) {
    invalid++;
    console.log(item.id, 'NULL (no valid cues)');
    continue;
  }
  const got = cues.wordStarts.flat();
  const ref = item.ref.wordStarts.flat();
  ref.forEach((r, i) => {
    if (r === null) return;
    words++;
    if (got[i] !== null) {
      covered++;
      vsRef.push(Math.abs(got[i] - r));
    }
  });
  const pyFile = py && join(py, `${item.id}.json`);
  if (pyFile && existsSync(pyFile)) {
    const p = JSON.parse(readFileSync(pyFile, 'utf8')).wordStarts.flat();
    p.forEach((x, i) => x !== null && got[i] !== null && vsPy.push(Math.abs(got[i] - x)));
  }
  console.log(
    item.id,
    `${item.duration}s in ${seconds.toFixed(2)}s`,
    `rss ${Math.round(process.memoryUsage().rss / 1e6)}MB`
  );
}
console.log(
  JSON.stringify(
    {
      files: items.length,
      invalid,
      coverage_pct: +((100 * covered) / words).toFixed(1),
      vs_stored_cues: stats(vsRef),
      ...(vsPy.length && {
        vs_python_fastconformer: stats(vsPy),
        python_exact_pct: +((100 * vsPy.filter((x) => x < 0.0015).length) / vsPy.length).toFixed(1),
      }),
      audio_s: Math.round(audio),
      wall_s: +wall.toFixed(1),
      rtf: +(wall / audio).toFixed(3),
    },
    null,
    1
  )
);
process.exit(0);
