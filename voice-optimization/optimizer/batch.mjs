#!/usr/bin/env node
/**
 * Round 3 arm 5: batch parity. Enceladus x every round-3 poem x 1 take through batchGenerateContent, with the
 * IDENTICAL request body arm 1 uses (trackABody, no temperature). One batch job; polls until done.
 *
 *   node --env-file=/path/to/.env voice-optimization/optimizer/batch.mjs --round 3 \
 *     --candidates candidates/round3-arms.json --poems-file candidates/round3-poems.json [--dry-run] [--max-wait-min 120]
 *
 * Resume-safe: the job name is saved to <run dir>/batch.json, so a re-run polls the existing job instead of
 * submitting another. Takes already in the manifest are skipped. Output audio goes through the same rawPcm
 * (keeps only the WAV data chunk, so the C2PA provenance chunk is dropped) and the same gates as the REST arms.
 * Response shape handled: operation.response.inlinedResponses.inlinedResponses[] (also operation.metadata.output).
 */
import fs from 'node:fs';
import path from 'node:path';
import { RUNS, API, STT_MODEL } from './lib/config.mjs';
import { spend, CapReached } from './lib/budget.mjs';
import { redact, log } from './lib/redact.mjs';
import { loadPoemsFile } from './lib/poems.mjs';
import { trackABody } from './lib/requests.mjs';
import { wavFromPcm, rawPcm, rateFromMime, encodeM4a, endBurst } from './lib/audio.mjs';
import { sttCheck, evaluate } from './lib/gates.mjs';

const argv = process.argv.slice(2);
const opt = (n, d) => {
  const i = argv.indexOf(`--${n}`);
  return i >= 0 ? argv[i + 1] : d;
};
const flag = (n) => argv.includes(`--${n}`);
const round = Number(opt('round', 3));
const candFile = opt('candidates');
const poemsFile = opt('poems-file');
const maxWaitMin = Number(opt('max-wait-min', 120));
const pollSec = Number(opt('poll-sec', 180));
const dryRun = flag('dry-run');
if (!candFile || !poemsFile) {
  console.error('usage: batch.mjs --round 3 --candidates <arms.json> --poems-file <poems.json> [--dry-run] [--max-wait-min 120] [--poll-sec 180]');
  process.exit(2);
}
if (!dryRun && !process.env.GEMINI_API_KEY) {
  console.error('GEMINI_API_KEY not set (run with node --env-file=/path/to/.env)');
  process.exit(2);
}

const raw = JSON.parse(fs.readFileSync(candFile, 'utf8'));
const arm1 = [...(raw.candidates || [])].find((c) => c.id === 'enc'); // batch parity is measured against arm 1
if (!arm1) throw new Error("candidates file needs the arm-1 candidate with id 'enc'");
const poems = loadPoemsFile(poemsFile);
const poemIds = Object.keys(poems);
const MODEL = arm1.model;
const voice = arm1.voice;

const requests = poemIds.map((poemId) => ({
  takeId: `Ar${round}-batch-${poemId}-${voice}-t1`,
  poemId,
  body: trackABody(poems[poemId].lines, arm1.style, voice, { temperature: arm1.temperature ?? null, seed: arm1.seed ?? null }),
}));

const runDir = path.join(RUNS, `A-r${round}`);
fs.mkdirSync(runDir, { recursive: true });
const batchBody = {
  batch: {
    display_name: `voice-round${round}-batch-parity`,
    input_config: { requests: { requests: requests.map((r) => ({ request: r.body, metadata: { key: r.takeId } })) } },
  },
};
fs.writeFileSync(path.join(runDir, 'batch-requests.json'), JSON.stringify(batchBody, null, 2));
log(`batch: ${requests.length} requests, model ${MODEL}, voice ${voice}; wrote batch-requests.json`);
if (dryRun) {
  log('dry run: no calls made');
  process.exit(0);
}

const key = process.env.GEMINI_API_KEY;
async function api(method, url, body) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 120000);
  try {
    const r = await Promise.race([
      fetch(url, { method, headers: { 'x-goog-api-key': key, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, signal: ac.signal }),
      new Promise((_, rej) => ac.signal.addEventListener('abort', () => rej(new Error('request timed out after 120s')))),
    ]);
    const text = await Promise.race([r.text(), new Promise((_, rej) => ac.signal.addEventListener('abort', () => rej(new Error('read timed out'))))]);
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      json = { raw: redact(text).slice(0, 300) };
    }
    return { status: r.status, json };
  } catch (e) {
    return { status: 0, json: { error: { message: redact(e.message) } } };
  } finally {
    clearTimeout(timer);
  }
}

const manifestPath = path.join(runDir, 'manifest.json');
const manifest = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : { track: 'A', round, createdAt: new Date().toISOString(), candidates: [], takes: [] };
const save = () => fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
if (!manifest.candidates.some((c) => c.id === 'batch')) manifest.candidates.push({ id: 'batch', arm: 'batch', model: MODEL, voice, temperature: null, notes: 'arm 5: identical body to arm 1 (enc) through batchGenerateContent' });
const todo = requests.filter((r) => !manifest.takes.some((t) => t.takeId === r.takeId && t.gen?.hasAudio !== undefined));
if (!todo.length) {
  log('all batch takes already in the manifest, nothing to do');
  process.exit(0);
}

const jobFile = path.join(runDir, 'batch.json');
let job = fs.existsSync(jobFile) ? JSON.parse(fs.readFileSync(jobFile, 'utf8')) : null;
const run = { max: null, tts: 0, sttModel: STT_MODEL };
if (!job) {
  // count every request in the job against the model's daily ceiling before submitting
  try {
    for (let i = 0; i < todo.length; i += 1) spend(MODEL, run);
  } catch (e) {
    if (e instanceof CapReached) {
      console.error(`not submitted: ${e.message}`);
      process.exit(3);
    }
    throw e;
  }
  const body = { batch: { ...batchBody.batch, input_config: { requests: { requests: todo.map((r) => ({ request: r.body, metadata: { key: r.takeId } })) } } } };
  const r = await api('POST', `${API}/models/${MODEL}:batchGenerateContent`, body);
  if (r.status !== 200 || !r.json.name) {
    console.error(`submit failed: ${r.status} ${redact(JSON.stringify(r.json.error || r.json)).slice(0, 400)}`);
    process.exit(4);
  }
  job = { name: r.json.name, submittedAt: new Date().toISOString(), keys: todo.map((x) => x.takeId) };
  fs.writeFileSync(jobFile, JSON.stringify(job, null, 2));
  log(`batch submitted: ${job.name}`);
} else {
  log(`resuming batch ${job.name}`);
}

const deadline = Date.now() + maxWaitMin * 60000;
let op;
for (;;) {
  const r = await api('GET', `${API}/${job.name}`);
  if (r.status === 200) {
    op = r.json;
    const state = op.metadata?.state || op.state || (op.done ? 'DONE' : 'UNKNOWN');
    log(`batch state: ${state}`);
    if (op.done || /SUCCEEDED|FAILED|CANCELLED|EXPIRED/.test(state)) break;
  } else {
    log(`poll status ${r.status}`);
  }
  if (Date.now() > deadline) {
    console.error(`still not done after ${maxWaitMin} min; re-run this command to keep polling (job ${job.name})`);
    process.exit(5);
  }
  await new Promise((res) => setTimeout(res, pollSec * 1000));
}
fs.writeFileSync(path.join(runDir, 'batch-result.meta.json'), JSON.stringify({ name: op.name, done: op.done, metadata: op.metadata, error: op.error }, null, 2));
if (op.error) {
  console.error(`batch failed: ${redact(JSON.stringify(op.error)).slice(0, 400)}`);
  process.exit(6);
}
const inlined = op.response?.inlinedResponses?.inlinedResponses || op.response?.inlinedResponses || op.metadata?.output?.inlinedResponses?.inlinedResponses || op.dest?.inlinedResponses || [];
log(`batch returned ${inlined.length} responses`);
const byKey = new Map(requests.map((r) => [r.takeId, r]));
let n = 0;
for (const item of inlined) {
  const takeId = item.metadata?.key;
  const req = byKey.get(takeId);
  if (!req) continue;
  const lines = poems[req.poemId].lines;
  const resp = item.response || {};
  const cand = resp.candidates?.[0];
  const part = cand?.content?.parts?.find((x) => x.inlineData?.data);
  const gen = {
    status: item.error ? 0 : 200, latencyMs: null, finishReason: cand?.finishReason, blockReason: resp.promptFeedback?.blockReason,
    hasAudio: !!part, text: cand?.content?.parts?.map((x) => x.text || '').join('') || '', usage: resp.usageMetadata,
    error: item.error ? redact(JSON.stringify(item.error)).slice(0, 300) : undefined,
  };
  const rec = { takeId, candidateId: 'batch', arm: 'batch', via: 'batch', model: MODEL, poemId: req.poemId, voice, temperature: null, seed: null, take: 1, gen, score: null };
  if (part) {
    const wavIn = Buffer.from(part.inlineData.data, 'base64');
    const pcm = rawPcm(wavIn); // same decoder as the REST arms: only the WAV data chunk is kept
    const rate = rateFromMime(part.inlineData.mimeType);
    rec.c2paBytesDropped = wavIn.length - 44 - pcm.length; // diagnostic: how much trailing metadata the decoder removed
    const base = path.join(runDir, takeId);
    fs.writeFileSync(`${base}.wav`, wavFromPcm(pcm, rate));
    encodeM4a(`${base}.wav`, `${base}.m4a`);
    rec.wav = `${takeId}.wav`;
    rec.file = `${takeId}.m4a`;
    rec.durationS = +(pcm.length / 2 / rate).toFixed(2);
    rec.endBurst = endBurst(pcm, rate);
    rec.stt = await sttCheck(`${base}.wav`, lines, run);
  }
  Object.assign(rec, evaluate({ track: 'A', gen, durationS: rec.durationS, lines, stt: rec.stt }));
  manifest.takes = manifest.takes.filter((t) => t.takeId !== takeId).concat(rec);
  save();
  n += 1;
}
save();
log(`batch decoded: ${n} takes, ${manifest.takes.filter((t) => t.via === 'batch' && t.pass).length} passed all gates`);
