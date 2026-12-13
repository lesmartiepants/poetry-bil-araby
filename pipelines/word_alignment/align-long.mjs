#!/usr/bin/env node
// Long-take check for the in-process aligner: align a stored recording locally and compare with the cues already stored.
//   node pipelines/word_alignment/align-long.mjs <rows.json> <dir with <poemId>.m4a> <poemId> [voice]
// rows.json: [{ poemId, voice, duration, lines, alignment }] (SELECT-only export of poem_audio joined to the poem text).
// Wrap in `/usr/bin/time -l` for the peak RSS.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { alignLocal, releaseAlignerModel } from '../../server/word-alignment-local.js';
import { estimateTokens, planAlignment } from '../../server/word-alignment-budget.js';

if (process.argv.includes('--help')) {
  console.log('Usage: node pipelines/word_alignment/align-long.mjs <rows-json> <work-dir> <poem-id> [voice]');
  process.exit(0);
}

// Linux: the kernel's high-water mark (VmHWM); elsewhere the current RSS (use /usr/bin/time -l for the peak).
const peakRssMB = () => {
  if (existsSync('/proc/self/status')) {
    const hwm = /VmHWM:\s+(\d+) kB/.exec(readFileSync('/proc/self/status', 'utf8'));
    if (hwm) return Math.round(Number(hwm[1]) / 1000);
  }
  return Math.round(process.memoryUsage().rss / 1e6);
};
const anonMB = () => {
  const m = existsSync('/proc/self/status') && /RssAnon:\s+(\d+) kB/.exec(readFileSync('/proc/self/status', 'utf8'));
  return m ? Math.round(Number(m[1]) / 1000) : undefined;
};
const [rowsFile, dir, id, voice = 'Orus'] = process.argv.slice(2);
const row = JSON.parse(readFileSync(rowsFile, 'utf8')).find(
  (r) => String(r.poemId) === id && r.voice === voice
);
const audio = readFileSync(join(dir, `${id}.m4a`));
const log = { info: (l, m) => console.log(`[${l}] ${m}`) };
console.log('plan', JSON.stringify(planAlignment({ seconds: row.duration, bytes: audio.length, lines: row.lines })), 'est tokens', estimateTokens(row.lines));
const t0 = Date.now();
const cues = await alignLocal({ audio, lines: row.lines, duration: row.duration, log });
const seconds = (Date.now() - t0) / 1000;
const got = cues.wordStarts.flat();
const ref = row.alignment.wordStarts.flat();
const diffs = ref.flatMap((r, i) => (r === null || got[i] === null ? [] : [Math.abs(got[i] - r)])).sort((a, b) => a - b);
const q = (p) => diffs[Math.min(diffs.length - 1, Math.floor(p * diffs.length))];
console.log(JSON.stringify({ id, voice, audio_s: row.duration, words: ref.length, compared: diffs.length,
  median_ms: Math.round(q(0.5) * 1000), p90_ms: Math.round(q(0.9) * 1000), max_ms: Math.round(diffs.at(-1) * 1000),
  exact_pct: +((100 * diffs.filter((d) => d < 0.0015).length) / diffs.length).toFixed(1),
  wall_s: +seconds.toFixed(1), peak_rss_mb: peakRssMB(), anon_mb_at_end: anonMB() }));
await releaseAlignerModel();
process.exit(0);
