#!/usr/bin/env node
/**
 * Pre-generate recitations for the curated poems (featured_poems plus every poem in a published collection).
 *
 *   Orus    x 2 takes through the Gemini Batch API, keep the SHORTER take that passes the gates
 *   Sulafat x 1 take
 *
 * Gates (server/recitation.js + server/redesign2.js): refusal, cut-off, length. No transcript check: the STT
 * "missing line" flag proved unreliable. Failed pairs are regenerated, up to --retries rounds.
 * Each finished take is encoded to m4a 64k and written to the Supabase Storage bucket `recitations` plus a
 * `poem_audio` row, exactly as the app's own Storage path does (supabaseRecitations).
 *
 *   set -a; . /path/to/.env; set +a
 *   node scripts/pregenerate-recitations.mjs --dry-run            # list the plan; read-only SELECTs, no writes
 *   node scripts/pregenerate-recitations.mjs --dry-run --limit 2
 *   node scripts/pregenerate-recitations.mjs                      # PRODUCTION WRITES: generates and uploads
 *
 * Flags: --dry-run  --limit N  --retries N (default 3)  --voices Orus,Sulafat  --overrides FILE
 *        --keep-old (treat a row from any model as stored; default replaces rows not made by gemini-3.8-flash-tts)
 *        --poll-sec N (default 60)  --max-wait-min N (default 240)  --db-env NAME (default DATABASE_URL)
 *        --responses FILE: import round 1 from a finished batch saved as JSONL instead of fetching it. A batch of
 *          ~260 takes returns one ~1.7 GB JSON, too big to fetch in 2 min or JSON.parse in Node: download it with
 *          curl, write one {metadata:{key}, response} per line, then re-run with --responses.
 * Needs DATABASE_URL (Supabase pooler), and for a real run GEMINI_API_KEY, SUPABASE_PROJECT_URL, SUPABASE_SECRET_KEY.
 * Resumable: pairs already stored are skipped, and an in-flight batch job is resumed from scripts/.pregen-state.json.
 */
import { readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import pg from 'pg';
import {
  expectedSeconds,
  preferredVoice,
  lineStartsFor,
  plausibleDuration,
  splitLines,
  supabaseRecitations,
} from '../server/redesign2.js';
import {
  TTS_MODEL,
  fileToM4a,
  parseTtsResponse,
  pcmSeconds,
  pcmToM4a,
  ttsBody,
} from '../server/recitation.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const API = 'https://generativelanguage.googleapis.com/v1beta';
const STATE_FILE = resolve(HERE, '.pregen-state.json');
export const RECIPE = { Orus: 2, Sulafat: 1 }; // takes per voice
export const MANUAL_MODEL = 'manual-override';

// ── pure helpers (unit-tested in src/test/pregenerate-recitations.test.js) ─────────────────────────────

/** The overrides file: { overrides: [{ poemId, voice, file, note? }] }. An entry with no `file` is an undecided TODO and is ignored. */
export function loadOverrides(path) {
  if (!path || !existsSync(path)) return new Map();
  const base = dirname(resolve(path));
  const map = new Map();
  for (const o of JSON.parse(readFileSync(path, 'utf8')).overrides ?? []) {
    if (!o.file) continue;
    map.set(`${o.poemId}:${o.voice}`, isAbsolute(o.file) ? o.file : resolve(base, o.file));
  }
  return map;
}

/** What to do for each (poem, voice): skip what is stored, use an override file, or generate `takes` takes. */
export function buildPlan({ poems, voices, stored, overrides, keepOld = false }) {
  const plan = [];
  const decide = (poem, voice) => {
    const k = `${poem.id}:${voice}`;
    const model = stored.get(k);
    const have = model !== undefined && (keepOld || model === TTS_MODEL || model === MANUAL_MODEL);
    if (have) return { poem, voice, action: 'skip', why: `stored (${model})` };
    if (overrides.has(k)) return { poem, voice, action: 'override', file: overrides.get(k) };
    // A hand-picked recording that stands in for this voice (server/redesign2.js PREFERRED_RECORDING) makes a generated one pointless.
    const pv = preferredVoice(poem.id, voice);
    if (
      pv !== voice &&
      (overrides.has(`${poem.id}:${pv}`) || stored.get(`${poem.id}:${pv}`) === MANUAL_MODEL)
    )
      return { poem, voice, action: 'skip', why: `served by the ${pv} recording` };
    return { poem, voice, action: 'generate', takes: RECIPE[voice] ?? 1 };
  };
  for (const poem of poems) {
    for (const voice of voices) plan.push(decide(poem, voice));
    // Overrides for voices outside the recipe (the Iapetus take standing in for Orus) are stored under their real name.
    for (const k of overrides.keys()) {
      const [pid, voice] = k.split(':');
      if (Number(pid) === poem.id && !voices.includes(voice)) plan.push(decide(poem, voice));
    }
  }
  return plan;
}

/** Does this take pass the gates (refusal, cut-off, length)? */
export const takePasses = (lines, take) =>
  !take.problem && !!take.pcm?.length && plausibleDuration(lines, pcmSeconds(take.pcm));

/** Orus keeps the shorter passing take; a single-take voice keeps the one it has if it passes. Null when none passes. */
export function chooseTake(lines, takes) {
  const ok = takes.filter((t) => takePasses(lines, t));
  if (!ok.length) return null;
  return ok.reduce((a, b) => (b.pcm.length < a.pcm.length ? b : a));
}

/** The responses inside a finished batch operation (handles the shapes the API has used). */
export const inlinedOf = (op) =>
  op?.response?.inlinedResponses?.inlinedResponses ??
  op?.response?.inlinedResponses ??
  op?.metadata?.output?.inlinedResponses?.inlinedResponses ??
  op?.dest?.inlinedResponses ??
  [];

// ── Gemini Batch API ────────────────────────────────────────────────────────────────────────────────────

async function gemini(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: { 'x-goog-api-key': process.env.GEMINI_API_KEY, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(120_000),
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

/** Submit (or resume) one batch job for these requests [{ key, lines, voice }] and return Map(key -> parsed take). */
async function runBatch(requests, { round, pollSec, maxWaitMin, responsesFile }) {
  if (responsesFile) {
    // A finished batch's result saved as JSONL, one {metadata:{key}, response|error} per line. Large batches
    // (~260 takes is ~1.7 GB of JSON) are too big to fetch and JSON.parse in one go.
    const { createReadStream } = await import('node:fs');
    const { createInterface } = await import('node:readline');
    const out = new Map();
    for await (const line of createInterface({ input: createReadStream(responsesFile) })) {
      if (!line.trim()) continue;
      const item = JSON.parse(line);
      out.set(
        item.metadata?.key,
        item.error ? { pcm: null, problem: 'refusal' } : parseTtsResponse(item.response)
      );
    }
    console.log(`read ${out.size} responses from ${responsesFile}`);
    rmSync(STATE_FILE, { force: true });
    return out;
  }
  let job = existsSync(STATE_FILE) ? JSON.parse(readFileSync(STATE_FILE, 'utf8')) : null;
  if (!job) {
    const r = await gemini('POST', `${API}/models/${TTS_MODEL}:batchGenerateContent`, {
      batch: {
        display_name: `recitations-r${round}-${new Date().toISOString().slice(0, 10)}`,
        input_config: {
          requests: {
            requests: requests.map((q) => ({ request: ttsBody(q), metadata: { key: q.key } })),
          },
        },
      },
    });
    if (r.status !== 200 || !r.json.name) throw new Error(`batch submit failed: ${r.status}`);
    job = { name: r.json.name, round, keys: requests.map((q) => q.key) };
    writeFileSync(STATE_FILE, JSON.stringify(job, null, 2));
    console.log(`batch submitted: ${job.name} (${requests.length} takes)`);
  } else {
    console.log(`resuming batch ${job.name}`);
  }
  const deadline = Date.now() + maxWaitMin * 60_000;
  for (;;) {
    const r = await gemini('GET', `${API}/${job.name}`);
    const op = r.json;
    const state = op.metadata?.state ?? op.state ?? (op.done ? 'DONE' : 'UNKNOWN');
    console.log(`batch state: ${state}`);
    if (r.status === 200 && (op.done || /SUCCEEDED|FAILED|CANCELLED|EXPIRED/.test(state))) {
      if (op.error) throw new Error('batch failed');
      rmSync(STATE_FILE, { force: true });
      const out = new Map();
      for (const item of inlinedOf(op)) {
        const key = item.metadata?.key;
        out.set(
          key,
          item.error ? { pcm: null, problem: 'refusal' } : parseTtsResponse(item.response)
        );
      }
      return out;
    }
    if (Date.now() > deadline)
      throw new Error(`batch ${job.name} not done after ${maxWaitMin} min; re-run to keep polling`);
    await new Promise((r2) => setTimeout(r2, pollSec * 1000));
  }
}

// ── main ────────────────────────────────────────────────────────────────────────────────────────────────

const CURATED_SQL = `
  SELECT p.id, COALESCE(p.diacritized_content, p.content) AS arabic
  FROM poems p
  WHERE p.id IN (
    SELECT poem_id FROM featured_poems
    UNION
    SELECT cp.poem_id FROM collection_poems cp JOIN collections c ON c.id = cp.collection_id WHERE c.published
  )
  ORDER BY p.id`;

export async function main(argv) {
  const opt = (n, d) => (argv.includes(`--${n}`) ? argv[argv.indexOf(`--${n}`) + 1] : d);
  const dryRun = argv.includes('--dry-run');
  const limit = Number(opt('limit', 0)) || Infinity;
  const retries = Number(opt('retries', 3));
  const voices = opt('voices', 'Orus,Sulafat').split(',');
  const overridesPath = resolve(opt('overrides', resolve(HERE, 'recitation-overrides.json')));
  const dbUrl = process.env[opt('db-env', 'DATABASE_URL')];
  if (!dbUrl) throw new Error('DATABASE_URL is not set (source your .env: set -a; . .env; set +a)');
  const local = /localhost|127\.0\.0\.1/.test(dbUrl);
  const pool = new pg.Pool({
    connectionString: dbUrl,
    ssl: local ? false : { rejectUnauthorized: false },
    max: 2,
  });
  try {
    // Read-only: the curated set and what is already stored.
    const poems = (await pool.query(CURATED_SQL)).rows
      .map((r) => ({ id: r.id, lines: splitLines(r.arabic) }))
      .slice(0, limit);
    const stored = new Map(
      (await pool.query('SELECT poem_id, voice, model FROM poem_audio')).rows.map((r) => [
        `${r.poem_id}:${r.voice}`,
        r.model,
      ])
    );
    const overrides = loadOverrides(overridesPath);
    const plan = buildPlan({
      poems,
      voices,
      stored,
      overrides,
      keepOld: argv.includes('--keep-old'),
    });
    const count = (a) => plan.filter((p) => p.action === a).length;
    console.log(
      `${poems.length} curated poems, voices ${voices.join(', ')}: ${count('generate')} to generate, ${count('override')} from overrides, ${count('skip')} already stored`
    );
    for (const p of plan)
      console.log(
        `  ${String(p.poem.id).padStart(6)} ${p.voice.padEnd(8)} ${p.action.padEnd(8)} ` +
          (p.action === 'generate'
            ? `${p.takes} take(s), expected ~${expectedSeconds(p.poem.lines).toFixed(0)}s`
            : (p.file ?? p.why))
      );
    if (dryRun) return console.log('dry run: nothing generated, nothing written');

    for (const k of ['GEMINI_API_KEY', 'SUPABASE_PROJECT_URL', 'SUPABASE_SECRET_KEY'])
      if (!process.env[k]) throw new Error(`${k} is not set`);
    const store = supabaseRecitations(pool, {
      url: process.env.SUPABASE_PROJECT_URL,
      key: process.env.SUPABASE_SECRET_KEY,
    });
    const save = async (poem, voice, audio, duration, model) => {
      await store.put(poem.id, voice, {
        audio,
        lineStarts: lineStartsFor(poem.lines, duration),
        duration,
        model,
        replace: true,
      });
      console.log(`  stored ${poem.id}:${voice} ${duration}s (${model})`);
    };

    for (const p of plan.filter((x) => x.action === 'override')) {
      const { audio, duration } = await fileToM4a(p.file);
      await save(p.poem, p.voice, audio, duration, MANUAL_MODEL);
    }

    let todo = plan.filter((x) => x.action === 'generate');
    for (let round = 1; todo.length && round <= retries; round++) {
      console.log(`round ${round}: ${todo.length} pair(s)`);
      const requests = todo.flatMap((p) =>
        Array.from({ length: p.takes }, (_, i) => ({
          key: `${p.poem.id}:${p.voice}:${i + 1}`,
          lines: p.poem.lines,
          voice: p.voice,
        }))
      );
      const got = await runBatch(requests, {
        round,
        pollSec: Number(opt('poll-sec', 60)),
        maxWaitMin: Number(opt('max-wait-min', 240)),
        responsesFile: round === 1 ? opt('responses', null) : null,
      });
      const failed = [];
      for (const p of todo) {
        const takes = Array.from({ length: p.takes }, (_, i) =>
          got.get(`${p.poem.id}:${p.voice}:${i + 1}`)
        ).filter(Boolean);
        const best = chooseTake(p.poem.lines, takes);
        if (!best) {
          failed.push(p);
          console.log(
            `  ${p.poem.id}:${p.voice}: no take passed the gates (${takes.map((t) => t.problem ?? `${pcmSeconds(t.pcm ?? Buffer.alloc(0))}s`).join(', ')})`
          );
          continue;
        }
        await save(p.poem, p.voice, await pcmToM4a(best.pcm), pcmSeconds(best.pcm), TTS_MODEL);
      }
      todo = failed;
    }
    if (todo.length) {
      console.error(
        `${todo.length} pair(s) still failing after ${retries} rounds: ${todo.map((p) => `${p.poem.id}:${p.voice}`).join(' ')}`
      );
      process.exitCode = 1;
    }
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
