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
 *        --set curated|served (default curated). `served` = every poem the API can serve: the SERVING filters in
 *          server.js (quality_score >= 75, at most 24 verse lines by the '*' split).
 *        --batch-size N (default 180): takes per Batch API job. The set is split into jobs of about this many takes,
 *          submitted as an uploaded JSONL file; the finished job's responses FILE is streamed to disk and read line by
 *          line (the inline response of one big job is GBs of JSON and cannot be fetched or parsed). Rows are stored as
 *          each pair completes, so a crash loses at most the in-flight job, and an in-flight job resumes from the state file.
 *        --responses FILE: import round 1 from a finished batch saved as JSONL instead of fetching it. A batch of
 *          ~260 takes returns one ~1.7 GB JSON, too big to fetch in 2 min or JSON.parse in Node: download it with
 *          curl, write one {metadata:{key}, response} per line, then re-run with --responses.
 *        --ids-file FILE --replace --candidate-file merged.jsonl --stage-dir DIR:
 *          generate Orus and Sulafat from candidate lines for the listed served IDs, to local files only.
 *          Candidate rows may carry speech_lines when spoken and displayed line breaks differ.
 *          Use --dry-run to validate the selection before submitting. Legacy batch responses cannot be reused.
 * Needs DATABASE_URL (Supabase pooler), and for a real run GEMINI_API_KEY, SUPABASE_PROJECT_URL, SUPABASE_SECRET_KEY.
 * Resumable: pairs already stored are skipped, and an in-flight batch job is resumed from scripts/.pregen-state.json.
 */
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync, rmSync } from 'node:fs';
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
import { textHash } from '../server/word-alignment-cues.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const API = 'https://generativelanguage.googleapis.com/v1beta';
// --shard K/N runs a disjoint slice of the poems (poem index % N === K) with its own state file, so N copies can run in parallel.
const SHARD = (() => {
  const i = process.argv.indexOf('--shard');
  const [k, n] = i > 0 ? process.argv[i + 1].split('/').map(Number) : [0, 1];
  return { k, n };
})();
const STATE_FILE = resolve(HERE, SHARD.k ? `.pregen-state-${SHARD.k}.json` : '.pregen-state.json');
export const RECIPE = { Orus: 2, Sulafat: 1 }; // takes per voice
export const MANUAL_MODEL = 'manual-override';
const STAGED_BATCH_FORMAT = 1;
const sha256 = (value) => createHash('sha256').update(value).digest('hex');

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

/** Targeted replacements always stage both voices and always use an explicit candidate. */
export function stageOptions(argv) {
  const required = ['--ids-file', '--replace', '--candidate-file', '--stage-dir'];
  if (!required.some((flag) => argv.includes(flag))) return null;
  if (required.some((flag) => !argv.includes(flag))) {
    throw new Error(
      'Targeted replacement requires --ids-file, --replace, --candidate-file and --stage-dir'
    );
  }
  for (const flag of ['--limit', '--voices', '--keep-old']) {
    if (argv.includes(flag)) throw new Error(`${flag} cannot be used for targeted replacements`);
  }
  const value = (flag) => {
    const item = argv[argv.indexOf(flag) + 1];
    if (!item || item.startsWith('--')) throw new Error(`${flag} requires a value`);
    return item;
  };
  if (argv.includes('--set') && value('--set') !== 'served') {
    throw new Error('Targeted replacements require --set served');
  }
  return {
    idsFile: value('--ids-file'),
    candidateFile: value('--candidate-file'),
    dir: resolve(value('--stage-dir')),
  };
}

function loadStageInputs(stage) {
  const idTokens = readFileSync(stage.idsFile, 'utf8').trim().split(/\s+/);
  const ids = idTokens.map(Number);
  if (
    idTokens.some((token) => !/^[1-9]\d*$/.test(token)) ||
    ids.some((id) => !Number.isSafeInteger(id)) ||
    new Set(ids).size !== ids.length
  ) {
    throw new Error('--ids-file must contain unique positive integer poem IDs');
  }
  const candidates = new Map();
  for (const line of readFileSync(stage.candidateFile, 'utf8').split(/\r?\n/)) {
    if (!line.trim()) continue;
    const row = JSON.parse(line);
    if (!Number.isSafeInteger(row?.id) || row.id <= 0 || candidates.has(row.id)) {
      throw new Error(`Invalid or duplicate candidate ID: ${row?.id}`);
    }
    candidates.set(row.id, row);
  }
  return { ids, candidates };
}

const validLines = (lines) =>
  Array.isArray(lines) &&
  lines.length > 0 &&
  lines.every(
    (line) =>
      typeof line === 'string' && line === line.trim() && line.length > 0 && !/[\r\n*]/.test(line)
  );

/** Protect whole poems even when a preferred voice is stored under a different name. */
export function buildStagePlan({ ids, candidates, servedIds, stored, overrides }) {
  const manualIds = new Set();
  for (const [key, model] of stored) {
    if (model === MANUAL_MODEL) manualIds.add(Number(key.split(':')[0]));
  }
  for (const key of overrides.keys()) manualIds.add(Number(key.split(':')[0]));

  const voices = Object.keys(RECIPE);
  return ids.flatMap((id) => {
    if (!servedIds.has(id)) throw new Error(`Poem ${id} is outside the served set`);
    const row = candidates.get(id);
    if (!validLines(row?.lines)) throw new Error(`Poem ${id} is missing valid candidate lines`);
    const speechLines = row.speech_lines ?? row.lines;
    if (
      !validLines(speechLines) ||
      speechLines.join('').replace(/[\sـ]/gu, '') !== row.lines.join('').replace(/[\sـ]/gu, '')
    ) {
      throw new Error(`Poem ${id} has speech lines that differ from the candidate text`);
    }
    const poem = { id, lines: row.lines, speechLines };
    const manual = manualIds.has(id) || voices.some((voice) => preferredVoice(id, voice) !== voice);
    return voices.map((voice) =>
      manual
        ? { poem, voice, action: 'skip', why: 'poem has a manual recording override' }
        : { poem, voice, action: 'generate', takes: RECIPE[voice] }
    );
  });
}

export function batchRequests(pairs, staged = false) {
  return pairs.flatMap(({ poem, voice, takes }) =>
    Array.from({ length: takes }, (_, index) => {
      const key = `${poem.id}:${voice}:${index + 1}`;
      const request = { key, lines: poem.speechLines ?? poem.lines, voice };
      if (staged) request.key = `${key}:${sha256(JSON.stringify([TTS_MODEL, ttsBody(request)]))}`;
      return request;
    })
  );
}

export function validateStagedBatch(state, requests) {
  const expected = requests.map(({ key }) => key).sort();
  if (
    !expected.length ||
    state.format !== STAGED_BATCH_FORMAT ||
    !/^batches\/[\w-]+$/.test(state.name) ||
    typeof state.label !== 'string' ||
    !/^[\w-]+$/.test(state.label) ||
    !Array.isArray(state.keys) ||
    JSON.stringify([...state.keys].sort()) !== JSON.stringify(expected)
  ) {
    throw new Error('Staged batch state does not match the requested poem text, voices and takes');
  }
}

function saveAtomic(path, data) {
  const pending = `${path}.${randomUUID()}.tmp`;
  writeFileSync(pending, data, { flag: 'wx' });
  renameSync(pending, path);
}

function stageAudio(dir, poem, voice, audio, duration, model) {
  const audioHash = sha256(audio);
  const file = `${poem.id}-${voice}-${audioHash}.m4a`;
  const pair = { poem, voice, takes: RECIPE[voice] };
  const manifest = {
    poemId: poem.id,
    voice,
    model,
    duration,
    file,
    audioHash,
    lines: poem.lines,
    speechLines: poem.speechLines,
    textHash: textHash(poem.lines),
    speechTextHash: textHash(poem.speechLines),
    keys: batchRequests([pair], true).map(({ key }) => key),
  };
  saveAtomic(resolve(dir, file), audio);
  saveAtomic(resolve(dir, `${poem.id}-${voice}.json`), JSON.stringify(manifest, null, 2) + '\n');
}

function alreadyStaged(dir, pair) {
  const { poem, voice } = pair;
  const path = resolve(dir, `${poem.id}-${voice}.json`);
  if (!existsSync(path)) return false;
  const manifest = JSON.parse(readFileSync(path, 'utf8'));
  const expectedKeys = batchRequests([pair], true).map(({ key }) => key);
  if (
    manifest.poemId !== poem.id ||
    manifest.voice !== voice ||
    manifest.model !== TTS_MODEL ||
    !Number.isFinite(manifest.duration) ||
    manifest.duration <= 0 ||
    manifest.textHash !== textHash(poem.lines) ||
    manifest.speechTextHash !== textHash(poem.speechLines) ||
    JSON.stringify(manifest.keys) !== JSON.stringify(expectedKeys) ||
    !/^[a-f0-9]{64}$/.test(manifest.audioHash)
  ) {
    return false;
  }
  const file = `${poem.id}-${voice}-${manifest.audioHash}.m4a`;
  if (manifest.file !== file) return false;
  const audioPath = resolve(dir, file);
  return existsSync(audioPath) && sha256(readFileSync(audioPath)) === manifest.audioHash;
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

/** Retry a network call through transient failures (fetch failed, terminated, 5xx wrapped by callers). */
async function withRetry(fn, what, tries = 20) {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (i >= tries) throw e;
      console.log(
        `${what} failed (${e.message}${e.cause ? `: ${e.cause.code ?? e.cause.message}` : ''}), retry ${i}`
      );
      await new Promise((r) => setTimeout(r, Math.min(i * 10_000, 60_000)));
    }
  }
}

async function gemini(method, url, body) {
  return withRetry(() => geminiOnce(method, url, body), `${method} ${url.split('/').pop()}`);
}

async function geminiOnce(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: { 'x-goog-api-key': process.env.GEMINI_API_KEY, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(120_000),
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

const USAGE = { takes: 0, outputTokens: 0, audioTokens: 0, promptTokens: 0 };
const addUsage = (u) => {
  if (!u) return;
  USAGE.takes++;
  USAGE.outputTokens += u.candidatesTokenCount ?? 0;
  USAGE.promptTokens += u.promptTokenCount ?? 0;
  USAGE.audioTokens +=
    (u.candidatesTokensDetails ?? [])
      .filter((d) => d.modality === 'AUDIO')
      .reduce((n, d) => n + (d.tokenCount ?? 0), 0) || 0;
};
export const BATCH_PRICE_PER_M = 4.5; // USD per 1M output audio tokens, batch, until 2027-01-01
export const costUsd = (tokens) => (tokens / 1e6) * BATCH_PRICE_PER_M;

/** Split pairs into chunks of about `size` takes (a pair's takes stay together). */
export function chunkPairs(pairs, size) {
  const chunks = [];
  let cur = [];
  let n = 0;
  for (const p of pairs) {
    if (cur.length && n + p.takes > size) {
      chunks.push(cur);
      cur = [];
      n = 0;
    }
    cur.push(p);
    n += p.takes;
  }
  if (cur.length) chunks.push(cur);
  return chunks;
}

const parseLine = (line) => {
  const item = JSON.parse(line);
  const key = item.key ?? item.metadata?.key;
  if (item.error || !item.response) return [key, { pcm: null, problem: 'refusal' }];
  addUsage(item.response.usageMetadata);
  return [key, parseTtsResponse(item.response)];
};

/** Stream a JSONL file line by line, calling onItem(key, take) for each. */
async function readJsonl(file, onItem) {
  const { createReadStream } = await import('node:fs');
  const { createInterface } = await import('node:readline');
  for await (const line of createInterface({ input: createReadStream(file), crlfDelay: Infinity }))
    if (line.trim()) await onItem(...parseLine(line));
}

async function uploadJsonl(path, displayName) {
  const bytes = readFileSync(path);
  const start = await fetch(`https://generativelanguage.googleapis.com/upload/v1beta/files`, {
    method: 'POST',
    headers: {
      'x-goog-api-key': process.env.GEMINI_API_KEY,
      'X-Goog-Upload-Protocol': 'resumable',
      'X-Goog-Upload-Command': 'start',
      'X-Goog-Upload-Header-Content-Length': String(bytes.length),
      'X-Goog-Upload-Header-Content-Type': 'application/jsonl',
      'content-type': 'application/json',
    },
    body: JSON.stringify({ file: { display_name: displayName } }),
    signal: AbortSignal.timeout(120_000),
  });
  const url = start.headers.get('x-goog-upload-url');
  if (!url) throw new Error(`file upload start failed: ${start.status}`);
  const fin = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Length': String(bytes.length),
      'X-Goog-Upload-Offset': '0',
      'X-Goog-Upload-Command': 'upload, finalize',
    },
    body: bytes,
    signal: AbortSignal.timeout(600_000),
  });
  const json = await fin.json().catch(() => ({}));
  const name = json.file?.name;
  if (!name) throw new Error(`file upload failed: ${fin.status}`);
  return name;
}

async function downloadTo(fileName, dest) {
  const { createWriteStream } = await import('node:fs');
  const { Readable } = await import('node:stream');
  const { pipeline } = await import('node:stream/promises');
  const res = await fetch(
    `https://generativelanguage.googleapis.com/download/v1beta/${fileName}:download?alt=media`,
    { headers: { 'x-goog-api-key': process.env.GEMINI_API_KEY } }
  );
  if (!res.ok || !res.body) throw new Error(`download failed: ${res.status}`);
  await pipeline(Readable.fromWeb(res.body), createWriteStream(dest));
}

/**
 * Submit (or resume) ONE batch job for these requests [{ key, lines, voice }], wait for it, stream its responses file
 * to disk and call onItem(key, take) for each line. Returns the number of lines read.
 */
async function runBatch(
  requests,
  { label, pollSec, maxWaitMin, responsesFile, onItem, stateFile, dir, staged }
) {
  let job = existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, 'utf8')) : null;
  if (staged && job) {
    validateStagedBatch(job, requests);
    if (responsesFile)
      throw new Error('Cannot import responses while a staged batch is in progress');
  }
  if (responsesFile) {
    let n = 0;
    await readJsonl(responsesFile, (k, t) => (n++, onItem(k, t)));
    console.log(`read ${n} responses from ${responsesFile}`);
    return n;
  }
  mkdirSync(dir, { recursive: true });
  if (job && !job.name) job = null;
  if (!job) {
    const input = resolve(dir, `input-${label}.jsonl`);
    writeFileSync(
      input,
      requests.map((q) => JSON.stringify({ key: q.key, request: ttsBody(q) })).join('\n') + '\n'
    );
    const fileName = await withRetry(() => uploadJsonl(input, `recitations-${label}`), 'upload');
    // The Batch API caps queued work (429 RESOURCE_EXHAUSTED): wait for earlier jobs to drain and try again.
    let r;
    for (let attempt = 0; attempt < 120; attempt++) {
      r = await gemini('POST', `${API}/models/${TTS_MODEL}:batchGenerateContent`, {
        batch: { display_name: `recitations-${label}`, input_config: { file_name: fileName } },
      });
      if (r.status !== 429) break;
      if (attempt % 5 === 0)
        console.log(`batch queue full (429), waiting (attempt ${attempt + 1})`);
      await new Promise((r2) => setTimeout(r2, 60_000));
    }
    if (r.status !== 200 || !r.json.name)
      throw new Error(`batch submit failed: ${r.status} ${JSON.stringify(r.json).slice(0, 300)}`);
    job = { name: r.json.name, label, keys: requests.map((q) => q.key) };
    if (staged) {
      job.format = STAGED_BATCH_FORMAT;
      saveAtomic(stateFile, JSON.stringify(job, null, 2));
    } else {
      writeFileSync(stateFile, JSON.stringify(job, null, 2));
    }
    console.log(`batch submitted: ${job.name} (${requests.length} takes) ${label}`);
  } else {
    console.log(`resuming batch ${job.name} ${job.label}`);
  }
  const deadline = Date.now() + maxWaitMin * 60_000;
  for (;;) {
    const r = await gemini('GET', `${API}/${job.name}`);
    const op = r.json;
    const state = op.metadata?.state ?? op.state ?? (op.done ? 'DONE' : 'UNKNOWN');
    console.log(`${new Date().toISOString()} batch ${job.label} state: ${state}`);
    if (r.status === 200 && (op.done || /SUCCEEDED|FAILED|CANCELLED|EXPIRED/.test(state))) {
      if (op.error || /FAILED|CANCELLED|EXPIRED/.test(state)) {
        rmSync(stateFile, { force: true });
        throw new Error(`batch ${job.label} ${state}`);
      }
      const out =
        op.response?.responsesFile ?? op.metadata?.output?.responsesFile ?? op.dest?.fileName;
      let n = 0;
      if (out) {
        const dest = resolve(dir, `output-${job.label}.jsonl`);
        await withRetry(() => downloadTo(out, dest), 'download');
        await readJsonl(dest, (k, t) => (n++, onItem(k, t)));
        rmSync(dest, { force: true });
      } else {
        for (const item of inlinedOf(op)) {
          n++;
          await onItem(
            item.metadata?.key,
            item.error ? { pcm: null, problem: 'refusal' } : parseTtsResponse(item.response)
          );
        }
      }
      rmSync(stateFile, { force: true });
      return n;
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

// The poems the API serves: SERVING in server.js (quality_score >= 75, <= 24 verse lines split on '*').
// Same content expression as server.js poemContentExpr() (diacritized text when present).
export const SERVED_SQL = `
  SELECT p.id, COALESCE(p.diacritized_content, p.content) AS arabic
  FROM poems p
  WHERE p.quality_score >= 75
    AND array_length(string_to_array(COALESCE(p.diacritized_content, p.content), '*'), 1) <= 24
  ORDER BY p.id`;

export async function main(argv) {
  const opt = (n, d) => (argv.includes(`--${n}`) ? argv[argv.indexOf(`--${n}`) + 1] : d);
  const stage = stageOptions(argv);
  const stageInputs = stage && loadStageInputs(stage);
  const stateFile = stage
    ? resolve(stage.dir, `.batch-state-${SHARD.k}-of-${SHARD.n}.json`)
    : STATE_FILE;
  const workDir = stage ? resolve(stage.dir, '.batch-work') : resolve(HERE, '.pregen-work');
  const dryRun = argv.includes('--dry-run');
  const limit = Number(opt('limit', 0)) || Infinity;
  const retries = Number(opt('retries', 3));
  const voices = opt('voices', 'Orus,Sulafat').split(',');
  const defaultOverrides = resolve(HERE, 'recitation-overrides.json');
  const overridesPath = resolve(opt('overrides', defaultOverrides));
  const dbUrl = process.env[opt('db-env', 'DATABASE_URL')];
  if (!dbUrl) throw new Error('DATABASE_URL is not set (source your .env: set -a; . .env; set +a)');
  const local = /localhost|127\.0\.0\.1/.test(dbUrl);
  const pool = new pg.Pool({
    connectionString: dbUrl,
    ssl: local ? false : { rejectUnauthorized: false },
    max: 2,
  });
  pool.on('error', (e) => console.log(`pg pool error (ignored): ${e.message}`));
  try {
    // Read-only: the curated set and what is already stored.
    const set = opt('set', stage ? 'served' : 'curated');
    if (!['curated', 'served'].includes(set)) throw new Error('--set must be curated or served');
    const client = stage ? await pool.connect() : null;
    let poems;
    let stored;
    try {
      if (client) await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const db = client ?? pool;
      poems = (await db.query(set === 'served' ? SERVED_SQL : CURATED_SQL)).rows
        .map((r) => ({ id: r.id, lines: splitLines(r.arabic) }))
        .slice(0, limit);
      stored = new Map(
        (await db.query('SELECT poem_id, voice, model FROM poem_audio')).rows.map((r) => [
          `${r.poem_id}:${r.voice}`,
          r.model,
        ])
      );
      if (client) await client.query('COMMIT');
    } catch (error) {
      if (client) await client.query('ROLLBACK');
      throw error;
    } finally {
      client?.release();
    }
    const overrides =
      stage && overridesPath !== defaultOverrides
        ? new Map([...loadOverrides(defaultOverrides), ...loadOverrides(overridesPath)])
        : loadOverrides(overridesPath);
    const plan = stage
      ? buildStagePlan({
          ...stageInputs,
          servedIds: new Set(poems.map(({ id }) => id)),
          stored,
          overrides,
        })
      : buildPlan({ poems, voices, stored, overrides, keepOld: argv.includes('--keep-old') });
    const count = (a) => plan.filter((p) => p.action === a).length;
    console.log(
      `${stage ? stageInputs.ids.length : poems.length} ${set} poems, voices ${voices.join(', ')}: ${count('generate')} to generate, ${count('override')} from overrides, ${count('skip')} skipped`
    );
    const gen = plan.filter((p) => p.action === 'generate');
    const takesN = gen.reduce((n, p) => n + p.takes, 0);
    const secs = gen.reduce((n, p) => n + p.takes * expectedSeconds(p.poem.lines), 0);
    const maxSec = Math.max(0, ...gen.map((p) => expectedSeconds(p.poem.lines)));
    const batchSize = Number(opt('batch-size', 180));
    console.log(
      `${takesN} takes in ${chunkPairs(gen, batchSize).length} batch job(s) of ~${batchSize}; ` +
        `expected audio ${(secs / 3600).toFixed(1)} h (longest poem ~${maxSec.toFixed(0)} s)`
    );
    for (const tps of [12.6, 25])
      console.log(
        `  estimate at ${tps} audio tokens/s: ${((secs * tps) / 1e6).toFixed(2)}M tokens = $${costUsd(secs * tps).toFixed(2)} (batch $${BATCH_PRICE_PER_M}/1M)`
      );
    for (const p of set === 'served' && !stage ? [] : plan)
      console.log(
        `  ${String(p.poem.id).padStart(6)} ${p.voice.padEnd(8)} ${p.action.padEnd(8)} ` +
          (p.action === 'generate'
            ? `${p.takes} take(s), expected ~${expectedSeconds(p.poem.lines).toFixed(0)}s`
            : (p.file ?? p.why))
      );
    if (dryRun) return console.log('dry run: nothing generated, nothing written');
    if (stage) mkdirSync(stage.dir, { recursive: true });

    const requiredEnv = stage
      ? ['GEMINI_API_KEY']
      : ['GEMINI_API_KEY', 'SUPABASE_PROJECT_URL', 'SUPABASE_SECRET_KEY'];
    for (const key of requiredEnv) if (!process.env[key]) throw new Error(`${key} is not set`);
    const store = stage
      ? null
      : supabaseRecitations(pool, {
          url: process.env.SUPABASE_PROJECT_URL,
          key: process.env.SUPABASE_SECRET_KEY,
        });
    const save = async (poem, voice, audio, duration, model) => {
      if (stage) {
        stageAudio(stage.dir, poem, voice, audio, duration, model);
        console.log(`  staged ${poem.id}:${voice} ${duration}s (${model})`);
        return;
      }
      // Storage and the pooler fail transiently now and then (a Cloudflare 520): retry before giving up on the pair.
      for (let attempt = 1; ; attempt++) {
        try {
          await store.put(poem.id, voice, {
            audio,
            lineStarts: lineStartsFor(poem.lines, duration),
            duration,
            model,
            replace: true,
          });
          break;
        } catch (e) {
          if (attempt >= 5) throw e;
          console.log(`  store ${poem.id}:${voice} failed (${e.message}), retry ${attempt}`);
          await new Promise((r) => setTimeout(r, attempt * 5000));
        }
      }
      console.log(`  stored ${poem.id}:${voice} ${duration}s (${model})`);
    };

    for (const p of plan.filter((x) => x.action === 'override')) {
      const { audio, duration } = await fileToM4a(p.file);
      await save(p.poem, p.voice, audio, duration, MANUAL_MODEL);
    }

    const byPair = (p) => `${p.poem.id}:${p.voice}`;
    const pairFromKey = (key) => key?.split(':').slice(0, 2).join(':');
    const resumedBatch = () =>
      existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, 'utf8')) : null;
    const resume = resumedBatch();
    const inFlight = new Set(resume?.keys?.map(pairFromKey));
    let todo = plan.filter((x) => x.action === 'generate');
    if (SHARD.n > 1) {
      // Shard 0 also owns the pairs of a job still in flight from before sharding (its state file).
      todo = todo.filter(
        (p) => p.poem.id % SHARD.n === SHARD.k || (!stage && inFlight.has(byPair(p)))
      );
      console.log(`shard ${SHARD.k}/${SHARD.n}: ${todo.length} pair(s)`);
    }
    if (stage) {
      if (resume) {
        const runningPairs = todo.filter((pair) => inFlight.has(byPair(pair)));
        validateStagedBatch(resume, batchRequests(runningPairs, true));
      }
      todo = todo.filter((pair) => inFlight.has(byPair(pair)) || !alreadyStaged(stage.dir, pair));
    }
    for (let round = 1; todo.length && round <= retries; round++) {
      console.log(`round ${round}: ${todo.length} pair(s)`);
      let chunks = chunkPairs(todo, batchSize);
      const resume = resumedBatch();
      if (resume?.keys) {
        // An in-flight job from an earlier run: finish it first, then carry on with the rest.
        const inFlight = new Set(resume.keys.map(pairFromKey));
        const mine = todo.filter((p) => inFlight.has(byPair(p)));
        const rest = todo.filter((p) => !inFlight.has(byPair(p)));
        chunks = [mine, ...chunkPairs(rest, batchSize)].filter((c) => c.length);
      }
      const failed = [];
      for (const [ci, chunk] of chunks.entries()) {
        const label = `s${SHARD.k}-r${round}-c${ci + 1}of${chunks.length}-${Date.now()}`;
        const wanted = new Map(chunk.map((p) => [byPair(p), p]));
        const got = new Map();
        const requests = batchRequests(chunk, !!stage);
        const expectedKeys = new Set(requests.map(({ key }) => key));
        const keysByPair = Map.groupBy(
          requests.map(({ key }) => key),
          pairFromKey
        );
        const received = new Set();
        const done = new Set();
        const finish = async (p) => {
          const pair = byPair(p);
          done.add(pair);
          const keys = keysByPair.get(pair);
          const takes = keys.map((key) => got.get(key)).filter(Boolean);
          for (const key of keys) got.delete(key);
          const best =
            stage && takes.length !== keys.length
              ? null
              : chooseTake(p.poem.speechLines ?? p.poem.lines, takes);
          if (!best) {
            failed.push(p);
            console.log(
              `  ${p.poem.id}:${p.voice}: no take passed the gates (${takes.map((t) => t.problem ?? `${pcmSeconds(t.pcm ?? Buffer.alloc(0))}s`).join(', ') || 'no response'})`
            );
            return;
          }
          await save(p.poem, p.voice, await pcmToM4a(best.pcm), pcmSeconds(best.pcm), TTS_MODEL);
        };
        // Store each pair as soon as all its takes have been read, so memory stays at one pair of audio.
        const onItem = async (key, take) => {
          if (!expectedKeys.has(key)) {
            if (stage)
              throw new Error('Response does not match the requested poem text, voice and take');
            return;
          }
          if (stage && received.has(key)) throw new Error('Duplicate staged batch response');
          received.add(key);
          got.set(key, take);
          const pair = pairFromKey(key);
          const p = wanted.get(pair);
          if (!p || done.has(pair)) return;
          if (keysByPair.get(pair).every((key) => got.has(key))) await finish(p);
        };
        console.log(
          `${new Date().toISOString()} chunk ${ci + 1}/${chunks.length} (${requests.length} takes)`
        );
        await runBatch(requests, {
          label,
          pollSec: Number(opt('poll-sec', 60)),
          maxWaitMin: Number(opt('max-wait-min', 240)),
          responsesFile: round === 1 && ci === 0 ? opt('responses', null) : null,
          onItem,
          stateFile,
          dir: workDir,
          staged: !!stage,
        });
        for (const p of chunk) if (!done.has(byPair(p))) await finish(p); // pairs with a missing take
        console.log(
          `chunk ${ci + 1}/${chunks.length} done: ${done.size} pair(s) handled, ${failed.length} failed so far; ` +
            `usage so far ${USAGE.takes} takes, ${USAGE.outputTokens} output tokens ($${costUsd(USAGE.audioTokens || USAGE.outputTokens).toFixed(2)})`
        );
      }
      todo = failed;
    }
    console.log(
      `USAGE totals: ${USAGE.takes} takes, ${USAGE.outputTokens} output tokens (${USAGE.audioTokens} audio), ${USAGE.promptTokens} prompt tokens; ` +
        `output cost $${costUsd(USAGE.audioTokens || USAGE.outputTokens).toFixed(2)}`
    );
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
