#!/usr/bin/env node
/**
 * One round of the TTS voice optimisation loop. See LOOP.md.
 *
 *   node --env-file=/path/to/.env voice-optimization/optimizer/loop.mjs \
 *     --track A|B --round N --candidates <file.json> [--dry-run] [--max-calls K] [--heldout]
 *
 * Track A: gemini-3.8-flash-tts / -flash-lite-tts over REST generateContent, delivery in speech_metadata.style.
 * Track B: gemini-3.8-live over WebSocket, delivery in systemInstruction, user turn = raw poem.
 * GEMINI_API_KEY comes from the environment only and is never printed or stored.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  RUNS, OPT_DIR, TRACKS, TRAIN_POEMS, HELDOUT_POEM, VOICES, DEFAULT_MAX_CALLS, DAILY_CEILING,
  STT_MODEL, TAKES_PER_POEM, POEMS_PER_ROUND,
} from './lib/config.mjs';
import { CapReached, used } from './lib/budget.mjs';
import { post } from './lib/http.mjs';
import { redact, log } from './lib/redact.mjs';
import { loadPoems, loadPoemsFile } from './lib/poems.mjs';
import { candidateText, trackABody, trackAUrl, trackBMessages } from './lib/requests.mjs';
import { wavFromPcm, rawPcm, rateFromMime, encodeM4a, endBurst } from './lib/audio.mjs';
import { liveOnce } from './lib/live.mjs';
import { sttCheck, evaluate } from './lib/gates.mjs';

// ---------------------------------------------------------------- args
const argv = process.argv.slice(2);
const flag = (n) => argv.includes(`--${n}`);
const opt = (n, d) => {
  const i = argv.indexOf(`--${n}`);
  return i >= 0 ? argv[i + 1] : d;
};
const track = opt('track');
const round = Number(opt('round'));
const candFile = opt('candidates');
const dryRun = flag('dry-run');
const heldout = flag('heldout');
const maxCalls = Number(opt('max-calls', DEFAULT_MAX_CALLS));
const poemsArg = opt('poems'); // explicit poem ids, comma separated; needs --poems-file
const poemsFile = opt('poems-file');
const takesPer = Number(opt('takes', TAKES_PER_POEM));
const onlyIds = opt('only') ? opt('only').split(',') : null; // run just these candidate ids
if (!TRACKS[track] || !Number.isInteger(round) || round < 1 || !candFile) {
  console.error('usage: loop.mjs --track A|B --round N --candidates <file.json> [--dry-run] [--max-calls K] [--heldout] [--poems id,id --poems-file f.json] [--takes N]');
  process.exit(2);
}
if (!dryRun && !process.env.GEMINI_API_KEY) {
  console.error('GEMINI_API_KEY not set (run with node --env-file=/path/to/.env)');
  process.exit(2);
}

// ---------------------------------------------------------------- candidates
const raw = JSON.parse(fs.readFileSync(candFile, 'utf8'));
const candidates = (Array.isArray(raw) ? raw : [...(raw.candidates || []), ...(raw.variants || [])]).map((c) => ({ ...c })).filter((c) => !onlyIds || onlyIds.includes(c.id));
for (const c of candidates) {
  if (!c.id || !c.model || !candidateText(c)) throw new Error(`candidate ${c.id} needs id, model and style|systemInstruction`);
  if (!TRACKS[track].models.includes(c.model)) throw new Error(`candidate ${c.id}: model ${c.model} is not a Track ${track} model`);
}

// ---------------------------------------------------------------- plan (deterministic rotation)
const explicit = poemsArg ? poemsArg.split(',').map((x) => x.trim()).filter(Boolean) : null;
if (explicit && !poemsFile) throw new Error('--poems needs --poems-file');
const { poems, missing } = explicit ? { poems: loadPoemsFile(poemsFile), missing: [] } : loadPoems();
if (missing.length) console.error(`WARNING: poems not found: ${missing.join(', ')}`);
const poemIds = explicit
  ? explicit
  : heldout
  ? [HELDOUT_POEM]
  : Array.from({ length: POEMS_PER_ROUND }, (_, i) => TRAIN_POEMS[(2 * (round - 1) + i) % TRAIN_POEMS.length]);
const voice = VOICES[(round - 1) % VOICES.length];
for (const id of poemIds) if (!poems[id]) throw new Error(`poem ${id} not found`);

const calls = [];
for (const c of candidates)
  for (const poemId of c.poems ? c.poems.map(String) : poemIds)
    for (let t = 1; t <= (c.takes ?? takesPer); t += 1) { // a candidate may carry its own poem subset and take count
      const lines = poems[poemId].lines;
      const v = c.voice || voice; // a candidate voice overrides the rotation voice
      const temperature = c.temperature ?? null; // null: field omitted, body identical to the recipe
      const seed = c.seed ?? null;
      const takeId = `${track}r${round}-${c.id}-${poemId}-${v}-t${t}`;
      const request =
        track === 'A'
          ? { url: trackAUrl(c.model), body: trackABody(lines, candidateText(c), v, { temperature, seed }) }
          : trackBMessages(lines, candidateText(c), v, c.model);
      calls.push({ takeId, candidateId: c.id, arm: c.arm || c.id, via: 'rest', model: c.model, poemId, voice: v, temperature, seed, take: t, request });
    }

const runDir = path.join(RUNS, `${track}-r${round}`);
fs.mkdirSync(runDir, { recursive: true });
fs.writeFileSync(path.join(runDir, 'requests.json'), JSON.stringify(calls.map((c) => ({ takeId: c.takeId, ...c.request })), null, 2));
const plan = {
  track, round, voice, poems: poemIds, heldout, candidates: candidates.map((c) => c.id), maxCalls,
  plannedGenerationCalls: calls.length, willRun: Math.min(calls.length, maxCalls),
  sttCallsIfAllPass: Math.min(calls.length, maxCalls),
  dailyUsed: Object.fromEntries([...TRACKS[track].models, STT_MODEL].map((m) => [m, `${used(m)}/${DAILY_CEILING}`])),
  calls: calls.map((c) => ({ takeId: c.takeId, model: c.model, poemId: c.poemId, voice: c.voice, ...(c.temperature != null ? { temperature: c.temperature } : {}), ...(c.seed != null ? { seed: c.seed } : {}), take: c.take })),
};
fs.writeFileSync(path.join(runDir, 'plan.json'), JSON.stringify(plan, null, 2));
log(`${track}-r${round}: ${calls.length} planned calls (cap ${maxCalls}), voice ${voice}, poems ${poemIds.join(',')}`);
if (dryRun) {
  log(`dry run: wrote ${path.join(runDir, 'requests.json')} and plan.json, no calls made`);
  process.exit(0);
}

// ---------------------------------------------------------------- run
const manifestPath = path.join(runDir, 'manifest.json');
const manifest = fs.existsSync(manifestPath)
  ? JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  : { track, round, voice, poems: poemIds, heldout, createdAt: new Date().toISOString(), candidates: [],
      poemMeta: explicit ? Object.fromEntries(poemIds.map((id) => [id, { title: poems[id].title, poet: poems[id].poet, mood: poems[id].mood, feeling: poems[id].feeling, moodGroup: poems[id].moodGroup }])) : undefined, takes: [] };
for (const { id, arm, model, notes, voice: cv, temperature, seed } of candidates) {
  if (!manifest.candidates.some((x) => x.id === id)) manifest.candidates.push({ id, arm: arm || id, model, notes, ...(cv ? { voice: cv } : {}), temperature: temperature ?? null, ...(seed != null ? { seed } : {}) });
}
const save = () => fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
const run = { max: maxCalls, tts: 0, sttModel: STT_MODEL };

const scorePy = path.join(OPT_DIR, 'score.py');
function score(wav) {
  if (!fs.existsSync(scorePy)) return null;
  const r = spawnSync('python3', [scorePy, wav], { encoding: 'utf8', timeout: 120000 });
  if (r.status !== 0) return { error: redact((r.stderr || '').slice(0, 200)) };
  try {
    return JSON.parse(r.stdout);
  } catch {
    const n = Number(r.stdout.trim());
    return Number.isFinite(n) ? n : { raw: r.stdout.trim().slice(0, 200) };
  }
}

async function generate(call) {
  const lines = poems[call.poemId].lines;
  if (track === 'A') {
    const { status, json, latencyMs } = await post(call.request.url, call.request.body, call.model, run);
    const cand = json.candidates?.[0];
    const part = cand?.content?.parts?.find((x) => x.inlineData?.data);
    const gen = {
      status, latencyMs, finishReason: cand?.finishReason, blockReason: json.promptFeedback?.blockReason,
      hasAudio: !!part, text: cand?.content?.parts?.map((x) => x.text || '').join('') || '',
      usage: json.usageMetadata, error: status !== 200 ? redact(JSON.stringify(json.error || json).slice(0, 300)) : undefined,
    };
    return { gen, pcm: part ? rawPcm(Buffer.from(part.inlineData.data, 'base64')) : null, rate: rateFromMime(part?.inlineData?.mimeType), lines };
  }
  const r = await liveOnce(call.request, call.model, run);
  const gen = {
    status: r.error ? 0 : 200, latencyMs: r.totalMs, firstChunkMs: r.firstChunkMs, liveReason: r.reason, usage: r.usage,
    hasAudio: r.pcm.length > 0, error: r.error, text: '',
  };
  return { gen, pcm: r.pcm.length ? r.pcm : null, rate: rateFromMime(r.mime), lines };
}

let stopped = null;
for (const call of calls) {
  if (manifest.takes.some((t) => t.takeId === call.takeId && t.gen?.hasAudio !== undefined)) continue; // resume
  log(`take ${call.takeId}`);
  try {
    const { gen, pcm, rate, lines } = await generate(call);
    const rec = { takeId: call.takeId, candidateId: call.candidateId, model: call.model, poemId: call.poemId, voice: call.voice, temperature: call.temperature, seed: call.seed, arm: call.arm, via: call.via, take: call.take, gen };
    if (pcm) {
      const base = path.join(runDir, call.takeId);
      fs.writeFileSync(`${base}.wav`, wavFromPcm(pcm, rate));
      encodeM4a(`${base}.wav`, `${base}.m4a`); // full audio, never trimmed
      rec.wav = `${call.takeId}.wav`;
      rec.file = `${call.takeId}.m4a`;
      rec.durationS = +(pcm.length / 2 / rate).toFixed(2);
      rec.endBurst = endBurst(pcm, rate); // diagnostic only
      rec.stt = await sttCheck(`${base}.wav`, lines, run);
      rec.score = score(`${base}.wav`);
    } else {
      rec.score = null;
    }
    Object.assign(rec, evaluate({ track, gen, durationS: rec.durationS, lines, stt: rec.stt }));
    manifest.takes = manifest.takes.filter((t) => t.takeId !== call.takeId).concat(rec);
    save();
  } catch (e) {
    if (e instanceof CapReached) {
      stopped = e.message;
      break;
    }
    log(`  failed: ${redact(e.message)}`);
    manifest.takes.push({ takeId: call.takeId, candidateId: call.candidateId, model: call.model, poemId: call.poemId, voice: call.voice, temperature: call.temperature, seed: call.seed, arm: call.arm, via: call.via, take: call.take, pass: false, score: null, gen: { error: redact(e.message) } });
    save();
  }
}
manifest.stoppedEarly = stopped;
manifest.generationCalls = (manifest.generationCalls || 0) + run.tts;
save();
log(stopped ? `stopped cleanly: ${stopped}` : 'round complete');
log(`${manifest.takes.filter((t) => t.pass).length}/${manifest.takes.length} takes passed all gates; manifest ${manifestPath}`);
