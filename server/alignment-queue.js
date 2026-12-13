// Background word alignment: nothing here runs inside a request. Three pieces share one in-process queue
// (concurrency 1, so at most one model run at a time on a 0.5 CPU / 512 MB instance):
//   - createAlignmentQueue: aligns a stored recording and writes ONLY `word_alignment`, conditioned on the path;
//   - sweepAlignments: finds rows with no (or another version of) alignment, curated poems first, and queues them;
//   - startAlignmentSweeper: runs a small sweep on a slow timer. It is also the backfill. pipelines/word_alignment/backfill-word-alignment.mjs
//     runs the same sweep once from the command line.
import { Buffer } from 'node:buffer';
import process from 'node:process';
import { setTimeout as wait } from 'node:timers/promises';
import { planAlignment } from './word-alignment-budget.js';
import { GEMINI_VERSION } from './word-alignment-gemini.js';
import { localModelPresent } from './word-alignment-local.js';
import { matchingAlignment, sweepTarget } from './word-alignment.js';

const jobKey = (job) => `${job.poemId}:${job.voice}:${job.path ?? ''}`;

/**
 * @param {{ align: Function, write: Function, log?: object }} deps
 *   align({ audio, lines, duration }) -> cues | null;  write(poemId, voice, path, cues) -> rows written (0 = the take changed)
 */
export function createAlignmentQueue({ align, write, log = {} }) {
  const pending = [];
  const waiting = new Map(); // key -> promise, so a double enqueue aligns once
  let running = false;

  async function runOne(job) {
    const { poemId, voice, path, lines, duration } = job;
    const t0 = Date.now();
    try {
      const cues = matchingAlignment(await align(job), lines, duration);
      if (!cues) {
        log.info?.('Align', `${poemId}:${voice}: no usable word cues`);
        return 'failed';
      }
      const written = await write(poemId, voice, path, cues);
      log.info?.(
        'Align',
        `${poemId}:${voice}: ${cues.version} in ${((Date.now() - t0) / 1000).toFixed(1)}s, ${written === 0 ? 'take changed, not stored' : 'stored'}`
      );
      return written === 0 ? 'skipped' : 'written';
    } catch (error) {
      log.error?.('Align', `${poemId}:${voice} word alignment: ${error.message}`);
      return 'failed';
    }
  }

  async function pump() {
    if (running) return;
    running = true;
    try {
      while (pending.length) {
        const { job, resolve } = pending.shift();
        resolve(await runOne(job));
        await wait(0); // let requests in between jobs
      }
    } finally {
      running = false;
    }
  }

  return {
    /** Resolves to 'written' | 'skipped' | 'failed'. `low` jobs (the sweeper's) go behind live ones. */
    enqueue(job, { low = false } = {}) {
      const key = jobKey(job);
      if (waiting.has(key)) return waiting.get(key);
      const promise = new Promise((resolve) => {
        const entry = { job, resolve, low };
        const firstLow = pending.findIndex((e) => e.low);
        if (low || firstLow < 0) pending.push(entry);
        else pending.splice(firstLow, 0, entry);
      }).finally(() => waiting.delete(key));
      waiting.set(key, promise);
      pump();
      return promise;
    },
    get busy() {
      return running || pending.length > 0;
    },
    /** Resolves when everything queued so far has finished. */
    async idle() {
      while (running || pending.length) await wait(5);
    },
  };
}

const CURATED_FIRST = `
  SELECT pa.poem_id, pa.voice, pa.path, pa.duration, CONTENT AS arabic,
         pa.word_alignment->>'version' AS version,
         (EXISTS (SELECT 1 FROM featured_poems f WHERE f.poem_id = pa.poem_id)
          OR EXISTS (SELECT 1 FROM collection_poems cp JOIN collections c ON c.id = cp.collection_id
                     WHERE cp.poem_id = pa.poem_id AND c.published)) AS curated
  FROM poem_audio pa JOIN poems p ON p.id = pa.poem_id
  WHERE pa.path LIKE '%.m4a'
    AND (pa.word_alignment IS NULL
         OR ($1::text IS NOT NULL AND pa.word_alignment->>'version' IS DISTINCT FROM $1))
    AND pa.poem_id % $3 = $4
  ORDER BY curated DESC, pa.poem_id, pa.voice
  LIMIT $2`;

export const audioUrl = (path, root = process.env.SUPABASE_PROJECT_URL) =>
  `${String(root).replace(/\/$/, '')}/storage/v1/object/public/recitations/${path}`;

/**
 * One pass: align up to `limit` rows that need it, one at a time, pausing between rows.
 * `splitLines` is passed in (it lives in redesign2.js, which imports this file).
 * Returns the rows it looked at; with dryRun it only lists them.
 */
export async function sweepAlignments({
  pool,
  contentExpr,
  splitLines,
  queue,
  log = {},
  limit = 5,
  pauseMs = 5_000,
  dryRun = false,
  shard = [0, 1], // [k, n]: only poems with id % n === k, so several backfills can run side by side
  failed = new Set(),
  fetchAudio = async (path) => {
    const res = await fetch(audioUrl(path), { signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`Storage ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  },
}) {
  const target = sweepTarget();
  if (!target) return [];
  const { rows } = await pool.query(CURATED_FIRST.replace('CONTENT', contentExpr()), [
    target.version,
    limit + failed.size,
    shard[1],
    shard[0],
  ]);
  const todo = rows.filter((row) => !failed.has(row.path)).slice(0, limit);
  const out = [];
  for (const row of todo) {
    const item = { poemId: row.poem_id, voice: row.voice, path: row.path, curated: row.curated };
    out.push(item);
    if (dryRun) continue;
    try {
      const lines = splitLines(row.arabic);
      const duration = Number(row.duration);
      if (!lines.length) throw new Error('poem has no lines');
      // A take that is too long for local alignment would only get Gemini cues again: keep the ones it has.
      if (
        row.version === GEMINI_VERSION &&
        planAlignment({ seconds: duration, lines, localReady: localModelPresent() }).engine !==
          'local'
      ) {
        failed.add(row.path);
        item.result = 'kept';
        continue;
      }
      const audio = await fetchAudio(row.path);
      const result = await queue.enqueue({ ...item, audio, lines, duration }, { low: true });
      item.result = result;
      failed.add(row.path); // tried once this process: a row that stays stale must not cost a call every pass
    } catch (error) {
      failed.add(row.path);
      item.result = 'failed';
      log.error?.('Align', `sweep ${row.poem_id}:${row.voice}: ${error.message}`);
    }
    if (todo.at(-1) !== row) await wait(pauseMs);
  }
  return out;
}

/**
 * Slow background loop. Not started under TTS_FAKE=1, tests, or RECITATION_ALIGNER=off (alignerMode() is then 'off'),
 * and only for the local and gemini modes: the worker is the rollback path and is not swept.
 * Env: RECITATION_SWEEP_START_MS (60000), RECITATION_SWEEP_MINUTES (5), RECITATION_SWEEP_BATCH (5),
 *      RECITATION_SWEEP_PAUSE_MS (5000), RECITATION_SWEEP=off.
 */
export function startAlignmentSweeper({ pool, contentExpr, splitLines, queue, log = {} }) {
  if (
    process.env.VITEST ||
    process.env.NODE_ENV === 'test' ||
    process.env.RECITATION_SWEEP === 'off' ||
    !sweepTarget() ||
    !process.env.SUPABASE_PROJECT_URL
  )
    return null;
  const failed = new Set();
  let stopped = false;
  const tick = async () => {
    try {
      if (!queue.busy) {
        const done = await sweepAlignments({
          pool,
          contentExpr,
          splitLines,
          queue,
          log,
          failed,
          limit: Number(process.env.RECITATION_SWEEP_BATCH) || 5,
          pauseMs: Number(process.env.RECITATION_SWEEP_PAUSE_MS ?? 5_000),
        });
        if (done.length) log.info?.('Align', `sweep: ${done.length} row(s)`);
      }
    } catch (error) {
      log.error?.('Align', `sweep: ${error.message}`);
    }
    if (!stopped) schedule(Number(process.env.RECITATION_SWEEP_MINUTES || 5) * 60_000);
  };
  let timer;
  const schedule = (ms) => {
    timer = setTimeout(tick, ms);
    timer.unref?.();
  };
  schedule(Number(process.env.RECITATION_SWEEP_START_MS ?? 60_000));
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
