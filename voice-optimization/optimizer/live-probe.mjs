#!/usr/bin/env node
// Two extra Live sessions (one per model, 86021 Orus) that do NOT end on generationComplete, to see whether turnComplete
// ever follows and how long the socket stays open. Appends the result to runs/B-r1/manifest.json under `probes`.
import fs from 'node:fs';
import path from 'node:path';
import { RUNS, OPT_DIR, STT_MODEL } from './lib/config.mjs';
import { loadPoemsFile } from './lib/poems.mjs';
import { liveProdMessages } from './lib/requests.mjs';
import { liveOnce } from './lib/live.mjs';

const lines = loadPoemsFile(path.join(OPT_DIR, 'live-compare-poems.json'))['86021'].lines;
const mp = path.join(RUNS, 'B-r1', 'manifest.json');
const m = JSON.parse(fs.readFileSync(mp, 'utf8'));
m.probes = [];
const run = { max: 4, tts: 0, sttModel: STT_MODEL };
for (const model of ['gemini-3.1-flash-live-preview', 'gemini-3.8-live']) {
  const r = await liveOnce(liveProdMessages(lines, 'Orus', model), model, run); // production behaviour: only turnComplete / idle end it
  m.probes.push({ model, reason: r.reason, sawTurnComplete: r.sawTurnComplete, sawGenerationComplete: r.sawGenerationComplete, audioS: +(r.pcm.length / 48000).toFixed(2), lastAudioMs: r.lastAudioMs, secondsFromLastAudioToClose: r.msAfterLastAudio == null ? null : +(r.msAfterLastAudio / 1000).toFixed(2), totalS: +(r.totalMs / 1000).toFixed(1), error: r.error });
  console.log(JSON.stringify(m.probes.at(-1)));
}
m.liveSessions = (m.liveSessions || 0) + run.tts;
fs.writeFileSync(mp, JSON.stringify(m, null, 2));
