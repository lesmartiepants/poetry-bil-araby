#!/usr/bin/env node
/**
 * Blind Live-model comparison: gemini-3.1-flash-live-preview (production) vs gemini-3.8-live, same request except `model`.
 *   node --env-file=/Users/siraj/github/poetry-bil-araby/.env voice-optimization/optimizer/live-compare.mjs [--dry-run] [--max-calls 30] [--concurrency 3]
 * 2 poems x 3 voices x 2 models x 2 takes = 24 Live sessions into runs/B-r1 (OPT_RUNS overrides the runs folder; a dry run
 * writes plan files only). The request is what server.js /api/ai/live-tts sends for the production client (see
 * liveProdMessages). A take ends on turnComplete, or generationComplete (1.5 s grace), else on the lab idle timeout
 * (25 s after the last audio chunk). Nothing is dropped: gates are recorded, the user rates everything.
 * The 2026-11-29 takes must already be moved to runs/B-r1/old-2026-11-29/ (the script refuses to mix them in).
 */
import fs from 'node:fs';
import path from 'node:path';
import { RUNS, OPT_DIR, STT_MODEL } from './lib/config.mjs';
import { CapReached } from './lib/budget.mjs';
import { redact, log } from './lib/redact.mjs';
import { loadPoemsFile } from './lib/poems.mjs';
import { liveProdMessages, PROD_LIVE_TEMPERATURE } from './lib/requests.mjs';
import { wavFromPcm, rateFromMime, encodeM4a, endBurst } from './lib/audio.mjs';
import { liveOnce } from './lib/live.mjs';
import { sttCheck, evaluate } from './lib/gates.mjs';

const argv = process.argv.slice(2);
const opt = (n, d) => { const i = argv.indexOf(`--${n}`); return i >= 0 ? argv[i + 1] : d; };
const dryRun = argv.includes('--dry-run');
const maxCalls = Number(opt('max-calls', 30));
const concurrency = Number(opt('concurrency', 3));
if (!dryRun && !process.env.GEMINI_API_KEY) { console.error('GEMINI_API_KEY not set (run with node --env-file=...)'); process.exit(2); }

const MODELS = [
  { id: 'live31', model: 'gemini-3.1-flash-live-preview' },
  { id: 'live38', model: 'gemini-3.8-live' },
];
const VOICES = ['Orus', 'Enceladus', 'Iapetus'];
const poems = loadPoemsFile(path.join(OPT_DIR, 'live-compare-poems.json'));
const POEM_IDS = ['86021', '85909'];
const runDir = path.join(RUNS, 'B-r1');
fs.mkdirSync(runDir, { recursive: true });
if (!dryRun && fs.readdirSync(runDir).some((f) => f.startsWith('Br1-baseline'))) throw new Error('old 2026-11-29 takes are still in B-r1; move them to old-2026-11-29/ first');

const calls = [];
for (const poemId of POEM_IDS) for (const voice of VOICES) for (const m of MODELS) for (let t = 1; t <= 2; t += 1) {
  calls.push({ takeId: `Blc-${m.id}-${poemId}-${voice}-t${t}`, candidateId: m.id, model: m.model, poemId, voice, take: t, lines: poems[poemId].lines, request: liveProdMessages(poems[poemId].lines, voice, m.model) });
}
fs.writeFileSync(path.join(runDir, 'requests.json'), JSON.stringify({
  note: 'Each entry is the exact Live request for one take: WebSocket url (the API key is appended as ?key= at connect time and never stored), the setup message, then the turn message. Identical across models except setup.setup.model. Mirrors server.js /api/ai/live-tts as the production client calls it (systemInstruction = LIVE_SYSTEM_INSTRUCTION from src/prompts.js, no temperature field (production /new sends none, server.js temp 0 omits it), outputAudioTranscription {}, clientContent turnComplete true).',
  requests: calls.map((c) => ({ takeId: c.takeId, ...c.request })),
}, null, 2));
const plan = { track: 'B', round: 1, kind: 'live-compare', models: MODELS, voices: VOICES, poems: POEM_IDS, takesPerCell: 2, planned: calls.length, maxCalls, endRule: 'turnComplete, or generationComplete (+1.5 s grace), else idle 25 s after the last audio chunk', calls: calls.map(({ takeId, model, poemId, voice, take }) => ({ takeId, model, poemId, voice, take })) };
fs.writeFileSync(path.join(runDir, 'plan.json'), JSON.stringify(plan, null, 2));
log(`B-r1 live-compare: ${calls.length} planned sessions (cap ${maxCalls})`);
if (dryRun) process.exit(0);

const manifestPath = path.join(runDir, 'manifest.json');
const manifest = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : {
  track: 'B', round: 1, kind: 'live-compare', createdAt: new Date().toISOString(),
  notes: 'Blind comparison of production Live (gemini-3.1-flash-live-preview) vs gemini-3.8-live. Request identical except the model name: the production /new setup (LIVE_SYSTEM_INSTRUCTION persona, temperature 0 which server.js omits from generationConfig, outputAudioTranscription, clientContent+turnComplete). The 2026-11-29 3.8 Orus takes used the lab persona with no temperature, so they were moved to old-2026-11-29/ and the 3.8 Orus takes were regenerated under the production setup. Takes that fail a gate are kept; the user rates everything.',
  models: MODELS, voices: VOICES, poems: POEM_IDS,
  poemMeta: Object.fromEntries(POEM_IDS.map((id) => [id, { title: poems[id].title, poet: poems[id].poet }])),
  candidates: MODELS.map((m) => ({ id: m.id, model: m.model })), takes: [],
};
const save = () => fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
const run = { max: maxCalls, tts: 0, sttModel: STT_MODEL };

async function one(call) {
  let r;
  const attempts = [];
  for (let a = 1; a <= 2; a += 1) { // one retry only when the session produced no audio (connect/api error); counted against the cap
    r = await liveOnce(call.request, call.model, run, { endOnGenerationComplete: true });
    attempts.push(r.reason);
    if (r.pcm.length) break;
  }
  const rate = rateFromMime(r.mime);
  const gen = {
    status: r.error ? 0 : 200, latencyMs: r.totalMs, firstChunkMs: r.firstChunkMs, liveReason: r.reason, usage: r.usage, hasAudio: r.pcm.length > 0, error: r.error, text: '',
  };
  const rec = {
    takeId: call.takeId, candidateId: call.candidateId, model: call.model, poemId: call.poemId, voice: call.voice, take: call.take, via: 'live', temperature: PROD_LIVE_TEMPERATURE, gen,
    ending: {
      reason: r.reason, // complete (turnComplete) | generation-complete | idle | ws-close | ...
      sawTurnComplete: r.sawTurnComplete, sawGenerationComplete: r.sawGenerationComplete,
      endedOnIdleTimeout: r.reason === 'idle', idleSeconds: r.reason === 'idle' ? 25 : null,
      lastAudioMs: r.lastAudioMs, secondsFromLastAudioToClose: r.msAfterLastAudio == null ? null : +(r.msAfterLastAudio / 1000).toFixed(2),
      mime: r.mime, attempts,
    },
    transcript: r.transcript,
  };
  if (r.pcm.length) {
    const base = path.join(runDir, call.takeId);
    fs.writeFileSync(`${base}.wav`, wavFromPcm(r.pcm, rate)); // raw PCM straight from the socket, no container, nothing trimmed
    encodeM4a(`${base}.wav`, `${base}.m4a`);
    rec.wav = `${call.takeId}.wav`; rec.file = `${call.takeId}.m4a`;
    rec.durationS = +(r.pcm.length / 2 / rate).toFixed(2);
    rec.endBurst = endBurst(r.pcm, rate);
    rec.stt = await sttCheck(`${base}.wav`, call.lines, run);
  }
  const evalReason = r.reason === 'generation-complete' ? 'complete' : r.reason;
  Object.assign(rec, evaluate({ track: 'B', gen: { ...gen, liveReason: evalReason }, durationS: rec.durationS, lines: call.lines, stt: rec.stt }));
  rec.flags = { // recorded, never used to drop a take
    refusalOrNoAudio: !rec.gates.refusal.pass, cutoff: !rec.gates.cutoff.pass ? rec.gates.cutoff.reasons : [], lengthOutOfRange: !rec.gates.length.pass, sttFlags: rec.gates.stt.flags || [],
  };
  return rec;
}

let stopped = null;
const todo = calls.filter((c) => !manifest.takes.some((t) => t.takeId === c.takeId && t.gen?.hasAudio !== undefined));
let next = 0;
async function worker() {
  while (next < todo.length && !stopped) {
    const call = todo[next++];
    log(`take ${call.takeId}`);
    try {
      const rec = await one(call);
      manifest.takes = manifest.takes.filter((t) => t.takeId !== call.takeId).concat(rec);
      save();
      log(`  ${call.takeId}: ${rec.ending.reason} ${rec.durationS ?? 'no audio'}s pass=${rec.pass}`);
    } catch (e) {
      if (e instanceof CapReached) { stopped = e.message; break; }
      log(`  failed: ${redact(e.message)}`);
      manifest.takes.push({ takeId: call.takeId, candidateId: call.candidateId, model: call.model, poemId: call.poemId, voice: call.voice, take: call.take, pass: false, gen: { error: redact(e.message) } });
      save();
    }
  }
}
await Promise.all(Array.from({ length: concurrency }, worker));
manifest.stoppedEarly = stopped;
manifest.liveSessions = (manifest.liveSessions || 0) + run.tts;
save();
log(stopped ? `stopped: ${stopped}` : 'complete');
