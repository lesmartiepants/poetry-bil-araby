#!/usr/bin/env node
/* eslint-env node */
/**
 * TTS audio lab. Local only: no production writes, no Storage, no DB writes.
 *
 *   node scripts/tts-lab.mjs poems    # read curated poems (read-only SELECT via supabase CLI)
 *   node scripts/tts-lab.mjs side     # 3 poems x 3 models = 9 clips
 *   node scripts/tts-lab.mjs batch    # 10 poems through the Gemini Batch API (sequential fallback)
 *   node scripts/tts-lab.mjs encode   # AAC + Opus encodes with ffmpeg
 *   node scripts/tts-lab.mjs qa       # duration / silence / truncation / clipping checks
 *   node scripts/tts-lab.mjs page     # write index.html
 *   node scripts/tts-lab.mjs all
 *
 * The Gemini key is read in-process from the Render API (token in ~/.render/cli.yaml).
 * It is never printed and never written to disk.
 * Output (audio, results.json, index.html) goes to OUT, which must stay out of git.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const OUT = process.env.TTS_LAB_OUT || '/Users/siraj/.claude/jobs/0510d406/tmp/ttslab';
const SERVICE = 'srv-d6jdt05m5p6s73dmrsq0';
const API = 'https://generativelanguage.googleapis.com/v1beta';
const VOICE = 'Enceladus';
const CALL_CAP = 35;
const WAV_SIZE_BUDGET = 60 * 1024 * 1024;

// Prices per 1M tokens, from ai.google.dev pricing (checked 2026-11-28). 3.8 prices are the
// introductory rate through 2026-12-31 and double on 2027-01-01. Audio output = 25 tokens/s.
const MODELS = [
  {
    id: 'gemini-2.5-flash-preview-tts',
    label: '2.5 Flash (current)',
    std: [0.5, 10],
    batch: [0.25, 5],
  },
  {
    id: 'gemini-3.8-flash-tts',
    label: '3.8 Flash',
    std: [0.5, 9],
    batch: [0.25, 4.5],
    from2027: { std: [1, 18], batch: [0.5, 9] },
  },
  {
    id: 'gemini-3.8-flash-lite-tts',
    label: '3.8 Flash-Lite',
    std: [0.5, 6],
    batch: [0.25, 3],
    from2027: { std: [1, 12], batch: [0.5, 6] },
  },
];
const SIDE_IDS = { short: 86021, medium: 87286, long: 85954 };
const BATCH_IDS = [89072, 85330, 87778, 6818, 85310, 20480, 27314, 85970, 88897, 63382];

// Persona from src/prompts.js LIVE_SYSTEM_INSTRUCTION (read from the source so it never drifts).
const prompts = fs.readFileSync(new URL('../src/prompts.js', import.meta.url), 'utf8');
const personaSrc = prompts.match(/export const LIVE_SYSTEM_INSTRUCTION =([\s\S]*?);\n/)[1];
const PERSONA = Function(`return (${personaSrc})`)();

/** Same splitting as server/redesign2.js splitLines. */
const splitLines = (s) =>
  s
    ? s
        .split(/\s*\*\s*|\n+/)
        .map((x) => x.trim())
        .filter(Boolean)
    : [];

export function buildPrompt(lines) {
  return (
    'Read the following Arabic poem aloud, exactly as written, and say nothing else. ' +
    'Reading directions for the voice:\n\n' +
    PERSONA +
    '\n\nRead only the transcript between the markers. Do not read the markers or these directions.\n\n' +
    '<<<TRANSCRIPT\n' +
    lines.join('\n') +
    '\nTRANSCRIPT>>>'
  );
}

const p = (...a) => path.join(OUT, ...a);
const stateFile = () => p('results.json');
const loadState = () =>
  fs.existsSync(stateFile())
    ? JSON.parse(fs.readFileSync(stateFile(), 'utf8'))
    : { calls: 0, clips: {}, batch: null, poems: {} };
const saveState = (s) => fs.writeFileSync(stateFile(), JSON.stringify(s, null, 2));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(...a);

// ---------------------------------------------------------------- key (never printed or stored)
let KEY;
async function geminiKey() {
  if (KEY) return KEY;
  const cfg = fs.readFileSync(path.join(os.homedir(), '.render/cli.yaml'), 'utf8');
  const tok = cfg.match(/^api:\s*\n(?:[ \t]+.*\n)*?[ \t]+key:\s*(\S+)/m)?.[1];
  const host = cfg.match(/^\s+host:\s*(\S+)/m)?.[1]?.replace(/\/$/, '');
  if (!tok || !host) throw new Error('Render CLI config missing api.key/host');
  const r = await fetch(`${host}/services/${SERVICE}/env-vars`, {
    headers: { Authorization: `Bearer ${tok}` },
  });
  if (!r.ok) throw new Error(`Render env-vars HTTP ${r.status}`);
  const list = await r.json();
  const hit = list.map((e) => e.envVar || e).find((e) => e.key === 'GEMINI_API_KEY');
  if (!hit?.value) throw new Error('GEMINI_API_KEY not found on Render service');
  KEY = hit.value;
  return KEY;
}

async function gemini(state, method, url, body) {
  const key = await geminiKey();
  for (let attempt = 0; ; attempt += 1) {
    if (method === 'POST') {
      if (state.calls >= CALL_CAP) throw new Error(`Call cap ${CALL_CAP} reached`);
      state.calls += 1;
      saveState(state);
    }
    const t0 = Date.now();
    const r = await fetch(url, {
      method,
      headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    const latencyMs = Date.now() - t0;
    const text = await r.text();
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      json = { raw: text.slice(0, 300) };
    }
    if (r.status === 429 && attempt < 3) {
      const wait = 30000 * (attempt + 1);
      log(`  429, backing off ${wait / 1000}s`);
      await sleep(wait);
      continue;
    }
    if (r.status >= 500 && attempt < 1) {
      log(`  ${r.status}, one retry in 10s`);
      await sleep(10000);
      continue;
    }
    return { status: r.status, json, latencyMs };
  }
}

const genBody = (promptText) => ({
  contents: [{ parts: [{ text: promptText }] }],
  generationConfig: {
    responseModalities: ['AUDIO'],
    speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: VOICE } } },
  },
});

function extractAudio(resp) {
  const cand = resp?.candidates?.[0];
  const part = cand?.content?.parts?.find((x) => x.inlineData?.data);
  return {
    pcm: part ? Buffer.from(part.inlineData.data, 'base64') : null,
    mime: part?.inlineData?.mimeType,
    finishReason: cand?.finishReason,
    usage: resp?.usageMetadata
      ? {
          input: resp.usageMetadata.promptTokenCount,
          output: resp.usageMetadata.candidatesTokenCount,
          total: resp.usageMetadata.totalTokenCount,
        }
      : null,
  };
}

function wavFromPcm(pcm, rate = 24000) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + pcm.length, 4);
  h.write('WAVEfmt ', 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36);
  h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

function cost(model, usage, durationS, mode) {
  const price = MODELS.find((m) => m.id === model)[mode];
  const inTok = usage?.input ?? 0;
  const outTok = usage?.output ?? Math.round(durationS * 25);
  return (inTok * price[0] + outTok * price[1]) / 1e6;
}

function saveClip(state, key, meta, resp, extra) {
  const a = extractAudio(resp);
  if (!a.pcm) return false;
  const rate = Number(a.mime?.match(/rate=(\d+)/)?.[1] || 24000);
  const durationS = a.pcm.length / 2 / rate;
  fs.mkdirSync(p('wav'), { recursive: true });
  fs.writeFileSync(p('wav', `${key}.wav`), wavFromPcm(a.pcm, rate));
  state.clips[key] = {
    key,
    ...meta,
    ...extra,
    mime: a.mime,
    finishReason: a.finishReason,
    usage: a.usage,
    durationS: +durationS.toFixed(2),
    wavBytes: a.pcm.length + 44,
    costStd: cost(meta.model, a.usage, durationS, 'std'),
    costBatch: cost(meta.model, a.usage, durationS, 'batch'),
  };
  saveState(state);
  return true;
}

// ---------------------------------------------------------------- stages
function stagePoems(state) {
  const ids = [...Object.values(SIDE_IDS), ...BATCH_IDS];
  const sql = `SELECT p.id, p.title, p.title_en, po.name AS poet, COALESCE(po.name_en, po.name) AS poet_en, COALESCE(p.diacritized_content, p.content) AS arabic FROM poems p JOIN poets po ON po.id = p.poet_id WHERE p.id IN (${ids.join(',')})`;
  const raw = execFileSync('supabase', ['db', 'query', '--linked', sql, '-o', 'json'], {
    encoding: 'utf8',
    maxBuffer: 20e6,
  });
  const rows = JSON.parse(raw.slice(raw.indexOf('{'))).rows;
  for (const r of rows) {
    const lines = splitLines(r.arabic);
    state.poems[r.id] = {
      id: r.id,
      title: r.title,
      titleEn: r.title_en,
      poet: r.poet,
      poetEn: r.poet_en,
      lines,
      letters: lines.join('').replace(/[^ء-ي]/g, '').length,
    };
  }
  saveState(state);
  log(`poems: ${rows.length}/${ids.length}`);
}

async function stageSide(state) {
  for (const [size, id] of Object.entries(SIDE_IDS)) {
    for (const m of MODELS) {
      const key = `side-${size}-${m.id}`;
      if (state.clips[key]) continue;
      const poem = state.poems[id];
      const prompt = buildPrompt(poem.lines);
      state.prompt ||= { persona: PERSONA, example: prompt };
      log(`side ${size} ${m.id}`);
      const { status, json, latencyMs } = await gemini(
        state,
        'POST',
        `${API}/models/${m.id}:generateContent`,
        genBody(prompt)
      );
      const ok =
        status === 200 &&
        saveClip(
          state,
          key,
          { section: 'side', size, poemId: id, model: m.id, mode: 'per-request' },
          json,
          { latencyMs }
        );
      if (!ok) {
        state.clips[key] = {
          key,
          section: 'side',
          size,
          poemId: id,
          model: m.id,
          failed: true,
          status,
          error: JSON.stringify(json).slice(0, 300),
          latencyMs,
        };
        saveState(state);
        log(`  failed ${status}`);
      }
      await sleep(3000);
    }
  }
}

async function stageBatch(state, modelId = 'gemini-3.8-flash-tts') {
  const todo = BATCH_IDS.filter((id) => !state.clips[`batch-${id}`]?.durationS);
  if (!todo.length) return;
  const b = (state.batch ||= { model: modelId, status: 'not-started', notes: [] });
  const reqs = todo.map((id) => ({
    request: genBody(buildPrompt(state.poems[id].lines)),
    metadata: { key: String(id) },
  }));
  if (b.status === 'not-started') {
    const t0 = Date.now();
    const { status, json } = await gemini(
      state,
      'POST',
      `${API}/models/${modelId}:batchGenerateContent`,
      {
        batch: { display_name: 'tts-lab-10', input_config: { requests: { requests: reqs } } },
      }
    );
    if (status !== 200) {
      b.status = 'create-failed';
      b.error = `${status} ${JSON.stringify(json).slice(0, 300)}`;
      b.notes.push('batch create rejected');
      saveState(state);
    } else {
      b.name = json.name;
      b.submittedAt = t0;
      b.status = 'submitted';
      saveState(state);
    }
  }
  if (b.status === 'submitted') {
    log(`batch ${b.name} polling`);
    for (let i = 0; i < 180; i += 1) {
      await sleep(i < 4 ? 10000 : 30000);
      const { status, json } = await gemini(state, 'GET', `${API}/${b.name}`);
      const st = json?.metadata?.state || json?.state;
      if (status !== 200) {
        log(`  poll ${status}`);
        continue;
      }
      log(`  state ${st}`);
      if (/SUCCEEDED|FAILED|CANCELLED|EXPIRED/.test(st || '') || json.done) {
        b.finalState = st;
        b.turnaroundS = Math.round((Date.now() - b.submittedAt) / 1000);
        b.stats = json.metadata?.batchStats;
        const items =
          json.response?.inlinedResponses?.inlinedResponses ||
          json.metadata?.output?.inlinedResponses?.inlinedResponses ||
          [];
        b.itemCount = items.length;
        items.forEach((it, idx) => {
          const id = Number(it.metadata?.key ?? todo[idx]);
          if (it.response) {
            saveClip(
              state,
              `batch-${id}`,
              { section: 'batch', poemId: id, model: modelId, mode: 'batch' },
              it.response,
              { latencyMs: null }
            );
          } else {
            state.clips[`batch-${id}`] = {
              key: `batch-${id}`,
              section: 'batch',
              poemId: id,
              model: modelId,
              failed: true,
              error: JSON.stringify(it.error || it).slice(0, 300),
            };
          }
        });
        b.status = 'done';
        saveState(state);
        break;
      }
    }
    if (b.status === 'submitted') {
      b.notes.push('timed out waiting');
      b.status = 'timeout';
      saveState(state);
    }
  }
  // Fallback: anything still missing is generated sequentially.
  const missing = BATCH_IDS.filter((id) => !state.clips[`batch-${id}`]?.durationS);
  if (missing.length) {
    b.fallback = missing;
    b.notes.push(`sequential fallback for ${missing.length} poems`);
    for (const id of missing) {
      log(`fallback ${id}`);
      const { status, json, latencyMs } = await gemini(
        state,
        'POST',
        `${API}/models/${modelId}:generateContent`,
        genBody(buildPrompt(state.poems[id].lines))
      );
      const ok =
        status === 200 &&
        saveClip(
          state,
          `batch-${id}`,
          { section: 'batch', poemId: id, model: modelId, mode: 'sequential-fallback' },
          json,
          { latencyMs }
        );
      if (!ok)
        state.clips[`batch-${id}`] = {
          key: `batch-${id}`,
          section: 'batch',
          poemId: id,
          model: modelId,
          failed: true,
          status,
          error: JSON.stringify(json).slice(0, 300),
        };
      saveState(state);
      await sleep(3000);
    }
  }
}

const ALL_FORMATS = [
  { id: 'aac48', ext: 'm4a', dir: 'm4a48', args: ['-c:a', 'aac', '-b:a', '48k'] },
  { id: 'aac64', ext: 'm4a', dir: 'm4a64', args: ['-c:a', 'aac', '-b:a', '64k'] },
  { id: 'opus32', ext: 'webm', dir: 'opus32', args: ['-c:a', 'libopus', '-b:a', '32k'] },
  { id: 'opus48', ext: 'webm', dir: 'opus48', args: ['-c:a', 'libopus', '-b:a', '48k'] },
  { id: 'opus32ogg', ext: 'ogg', dir: 'opus32ogg', args: ['-c:a', 'libopus', '-b:a', '32k'] },
  { id: 'opus48ogg', ext: 'ogg', dir: 'opus48ogg', args: ['-c:a', 'libopus', '-b:a', '48k'] },
];

// .ogg Opus duplicates the .webm size; only encoded with TTS_LAB_OGG=1 (keeps the folder under 60 MB).
const FORMATS = process.env.TTS_LAB_OGG ? ALL_FORMATS : ALL_FORMATS.filter((f) => f.ext !== 'ogg');

function stageEncode(state) {
  for (const clip of Object.values(state.clips)) {
    if (!clip.durationS) continue;
    clip.files = {};
    for (const f of FORMATS) {
      fs.mkdirSync(p(f.dir), { recursive: true });
      const rel = `${f.dir}/${clip.key}.${f.ext}`;
      execFileSync('ffmpeg', [
        '-y',
        '-loglevel',
        'error',
        '-i',
        p('wav', `${clip.key}.wav`),
        '-ac',
        '1',
        ...f.args,
        p(rel),
      ]);
      clip.files[f.id] = { path: rel, bytes: fs.statSync(p(rel)).size };
    }
  }
  saveState(state);
  log('encoded');
}

function stageQa(state) {
  const clips = Object.values(state.clips).filter((c) => c.durationS);
  for (const c of clips) {
    const wav = fs.readFileSync(p('wav', `${c.key}.wav`));
    const n = (wav.length - 44) / 2;
    const s = new Int16Array(wav.buffer, wav.byteOffset + 44, n);
    let peak = 0,
      sumSq = 0,
      clipped = 0;
    for (let i = 0; i < n; i += 1) {
      const a = Math.abs(s[i]);
      if (a > peak) peak = a;
      sumSq += s[i] * s[i];
      if (a >= 32700) clipped += 1;
    }
    const rms = Math.sqrt(sumSq / n);
    const tailN = Math.round(0.03 * 24000);
    let tailSq = 0;
    for (let i = n - tailN; i < n; i += 1) tailSq += s[i] * s[i];
    const tailRms = Math.sqrt(tailSq / tailN);
    const sd = spawnSync(
      'ffmpeg',
      [
        '-hide_banner',
        '-i',
        p('wav', `${c.key}.wav`),
        '-af',
        'silencedetect=noise=-40dB:d=0.4',
        '-f',
        'null',
        '-',
      ],
      { encoding: 'utf8' }
    );
    const out = sd.stderr || '';
    const text = out || '';
    const starts = [...text.matchAll(/silence_start: ([\d.]+)/g)].map((m) => +m[1]);
    const ends = [...text.matchAll(/silence_end: ([\d.]+) \| silence_duration: ([\d.]+)/g)].map(
      (m) => [+m[1], +m[2]]
    );
    const sil = ends.map(([e, d]) => ({ start: +(e - d).toFixed(2), dur: +d.toFixed(2) }));
    if (starts.length > ends.length)
      sil.push({
        start: starts.at(-1),
        dur: +(c.durationS - starts.at(-1)).toFixed(2),
        trailing: true,
      });
    const lead = sil.find((x) => x.start < 0.05)?.dur ?? 0;
    const trail =
      sil.find((x) => x.trailing || Math.abs(x.start + x.dur - c.durationS) < 0.1)?.dur ?? 0;
    const internal = sil.filter((x) => x.start >= 0.05 && x.start + x.dur < c.durationS - 0.1);
    const poem = state.poems[c.poemId];
    c.qa = {
      lps: +(poem.letters / c.durationS).toFixed(2),
      peak: +(peak / 32768).toFixed(3),
      rms: +(rms / 32768).toFixed(3),
      clippedSamples: clipped,
      tailRatio: +(tailRms / (rms || 1)).toFixed(3),
      leadSilenceS: +lead.toFixed(2),
      trailSilenceS: +trail.toFixed(2),
      longestInternalS: internal.length ? Math.max(...internal.map((x) => x.dur)) : 0,
      internalCount: internal.length,
      flags: [],
    };
  }
  const med = [...clips.map((c) => c.qa.lps)].sort((a, b) => a - b)[Math.floor(clips.length / 2)];
  state.qaMedianLps = med;
  for (const c of clips) {
    const q = c.qa,
      f = q.flags;
    if (q.lps < med * 0.65)
      f.push(
        `slow: ${q.lps} letters/s vs median ${med} (expected-duration ratio ${(med / q.lps).toFixed(2)}x too long)`
      );
    if (q.lps > med * 1.35)
      f.push(`fast/short: ${q.lps} letters/s vs median ${med} (possible dropped text)`);
    if (q.leadSilenceS > 1) f.push(`long leading silence ${q.leadSilenceS}s`);
    if (q.trailSilenceS > 1.5) f.push(`long trailing silence ${q.trailSilenceS}s`);
    if (q.longestInternalS > 1.5) f.push(`long internal silence ${q.longestInternalS}s`);
    if (q.tailRatio > 0.35)
      f.push(
        `abrupt end or end burst (last 30 ms RMS ${q.tailRatio}x overall): possible truncation or click`
      );
    if (c.finishReason && c.finishReason !== 'STOP') f.push(`finishReason ${c.finishReason}`);
    if (q.clippedSamples > 5 || q.peak >= 0.999)
      f.push(`clipping: ${q.clippedSamples} samples, peak ${q.peak}`);
  }
  saveState(state);
  log(clips.map((c) => `${c.key}: ${c.qa.flags.join('; ') || 'ok'}`).join('\n'));
}

// ---------------------------------------------------------------- page
const esc = (s) =>
  String(s ?? '').replace(
    /[&<>"]/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]
  );
const kb = (n) => `${(n / 1024).toFixed(0)} KB`;
const usd = (n) => (n == null ? 'n/a' : `$${n < 0.01 ? n.toFixed(5) : n.toFixed(4)}`);

function stagePage(state) {
  // Drop batch WAV if the folder would exceed the budget.
  const du = () => +execFileSync('du', ['-sk', OUT], { encoding: 'utf8' }).split('\t')[0] * 1024;
  const batchWavMissing = Object.values(state.clips).some(
    (c) => c.section === 'batch' && !fs.existsSync(p('wav', `${c.key}.wav`))
  );
  let dropBatchWav = du() > WAV_SIZE_BUDGET || batchWavMissing;
  if (dropBatchWav)
    for (const c of Object.values(state.clips))
      if (c.section === 'batch') fs.rmSync(p('wav', `${c.key}.wav`), { force: true });
  const modelLabel = (id) => MODELS.find((m) => m.id === id)?.label || id;
  const side = Object.values(state.clips).filter((c) => c.section === 'side');
  const batch = Object.values(state.clips).filter((c) => c.section === 'batch');
  const title = (c) =>
    `${esc(state.poems[c.poemId]?.titleEn)} (${esc(state.poems[c.poemId]?.poetEn)})`;
  const flagBadge = (c) =>
    c.qa?.flags?.length
      ? `<span class="flag">${c.qa.flags.map(esc).join('<br>')}</span>`
      : '<span class="ok">QA ok</span>';
  const player = (c, fmt = 'aac64') =>
    c.files?.[fmt]
      ? `<audio controls preload="none" src="${c.files[fmt].path}"></audio>`
      : '<em>no audio</em>';

  const sideSections = Object.keys(SIDE_IDS)
    .map((size) => {
      const cs = MODELS.map((m) => state.clips[`side-${size}-${m.id}`]);
      const poem = state.poems[SIDE_IDS[size]];
      return `<h3>${size}: ${title({ poemId: poem.id })}, ${poem.lines.length} lines, ${poem.letters} letters</h3><div class="grid">${cs
        .map((c) =>
          c?.durationS
            ? `
<div class="card"><h4>${esc(modelLabel(c.model))}</h4><code>${esc(c.model)}</code>
<audio controls preload="none" src="${c.files?.aac64?.path}"></audio>
<div class="mini">WAV: <audio controls preload="none" src="wav/${c.key}.wav"></audio></div>
<div class="meta">${c.durationS}s, latency ${(c.latencyMs / 1000).toFixed(1)}s, tokens in/out ${c.usage?.input ?? '?'}/${c.usage?.output ?? '?'}, ${usd(c.costStd)}</div>${flagBadge(c)}</div>`
            : `<div class="card"><h4>${esc(modelLabel(c?.model))}</h4><div class="flag">FAILED ${esc(c?.status)} ${esc(c?.error)}</div></div>`
        )
        .join('')}</div>`;
    })
    .join('');

  const fmtKeys = FORMATS.map((f) => f.id);
  const fmtName = {
    aac48: 'AAC 48k (.m4a)',
    aac64: 'AAC 64k (.m4a)',
    opus32: 'Opus 32k (.webm)',
    opus48: 'Opus 48k (.webm)',
    opus32ogg: 'Opus 32k (.ogg)',
    opus48ogg: 'Opus 48k (.ogg)',
  };
  const fmtClip =
    side.find((c) => c.model === 'gemini-3.8-flash-tts' && c.size === 'medium' && c.files) ||
    side.find((c) => c.files);
  const formats = fmtClip
    ? `<p>Clip: ${esc(fmtClip.key)} (${fmtClip.durationS}s). Opus plays in Chrome, Firefox and Android. iOS Safari plays AAC in .m4a on every version; Opus in .webm/.ogg only on recent iOS (about 17.4/18.4 and later, verify on a device), so .m4a is the safe default.</p>
<div class="grid"><div class="card"><h4>WAV (original)</h4><audio controls preload="none" src="wav/${fmtClip.key}.wav"></audio><div class="meta">${kb(fmtClip.wavBytes)}</div></div>
${fmtKeys.map((f) => `<div class="card"><h4>${fmtName[f]}</h4><audio controls preload="none" src="${fmtClip.files[f].path}"></audio><div class="meta">${kb(fmtClip.files[f].bytes)} (${((fmtClip.files[f].bytes / fmtClip.wavBytes) * 100).toFixed(1)}% of WAV)</div></div>`).join('')}</div>`
    : '';

  const sizeRows = [...side, ...batch]
    .filter((c) => c.files)
    .map(
      (c) =>
        `<tr><td>${esc(c.key)}</td><td>${kb(c.wavBytes)}</td>${fmtKeys.map((f) => `<td>${kb(c.files[f].bytes)}</td>`).join('')}</tr>`
    )
    .join('');

  const costRows = MODELS.map((m) => {
    const cs = side.filter((c) => c.model === m.id && c.durationS);
    const avgStd =
      cs.reduce((a, c) => a + cost(m.id, c.usage, c.durationS, 'std'), 0) / (cs.length || 1);
    const avgBatch =
      cs.reduce((a, c) => a + cost(m.id, c.usage, c.durationS, 'batch'), 0) / (cs.length || 1);
    const avgDur = cs.reduce((a, c) => a + c.durationS, 0) / (cs.length || 1);
    const y27 = m.from2027
      ? cs.reduce(
          (a, c) =>
            a +
            ((c.usage?.input ?? 0) * m.from2027.std[0] +
              (c.usage?.output ?? c.durationS * 25) * m.from2027.std[1]) /
              1e6,
          0
        ) / (cs.length || 1)
      : avgStd;
    return `<tr><td>${esc(m.label)}</td><td><code>${m.id}</code></td><td>$${m.std[0]} / $${m.std[1]}</td><td>$${m.batch[0]} / $${m.batch[1]}</td>${['short', 'medium', 'long'].map((s) => `<td>${usd(side.find((c) => c.model === m.id && c.size === s)?.costStd)}</td>`).join('')}<td>${avgDur.toFixed(1)}s</td><td>$${(avgStd * 1000).toFixed(2)}</td><td>$${(avgBatch * 1000).toFixed(2)}</td><td>$${(y27 * 1000).toFixed(2)}</td></tr>`;
  }).join('');

  const b = state.batch;
  const batchInfo = b
    ? `<p>Model <code>${esc(b.model)}</code>. Status: ${esc(b.status)}${b.finalState ? ` (${esc(b.finalState)})` : ''}. Turnaround ${b.turnaroundS ?? 'n/a'}s. ${b.notes.map(esc).join('; ')} ${b.error ? `Error: ${esc(b.error)}` : ''}</p>`
    : '<p>Batch not run.</p>';
  const batchGrid = `<div class="grid">${batch.map((c) => `<div class="card"><h4>${title(c)}</h4><audio controls preload="none" src="${c.files?.aac64?.path}"></audio>${dropBatchWav ? '' : `<div class="mini">WAV: <audio controls preload="none" src="wav/${c.key}.wav"></audio></div>`}<div class="meta">${c.durationS ?? '?'}s, mode ${esc(c.mode)}, tokens ${c.usage?.input ?? '?'}/${c.usage?.output ?? '?'}, batch ${usd(c.costBatch)} vs per-request ${usd(c.costStd)}</div>${c.failed ? `<div class="flag">FAILED ${esc(c.error)}</div>` : flagBadge(c)}</div>`).join('')}</div>`;

  const qaRows = [...side, ...batch]
    .filter((c) => c.qa)
    .map(
      (c) =>
        `<tr class="${c.qa.flags.length ? 'bad' : ''}"><td>${esc(c.key)}</td><td>${c.durationS}s</td><td>${c.qa.lps}</td><td>${c.qa.leadSilenceS}/${c.qa.trailSilenceS}s</td><td>${c.qa.longestInternalS}s (${c.qa.internalCount})</td><td>${c.qa.peak}</td><td>${c.qa.clippedSamples}</td><td>${c.qa.tailRatio}</td><td>${c.qa.flags.map(esc).join('<br>') || 'ok'}</td></tr>`
    )
    .join('');

  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>TTS audio lab</title>
<style>
:root{--bg:#fff;--fg:#1a1a1a;--card:#f5f3ee;--line:#d8d4c8;--bad:#b00020;--ok:#2a7a3b}
@media (prefers-color-scheme:dark){:root{--bg:#141414;--fg:#eee;--card:#202020;--line:#3a3a3a;--bad:#ff6b81;--ok:#6fcf86}}
body{font:15px/1.5 system-ui,sans-serif;background:var(--bg);color:var(--fg);margin:0 auto;max-width:1100px;padding:16px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:12px}.card{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:10px}
audio{width:100%}.mini{font-size:12px}.meta{font-size:12px;opacity:.8;margin:4px 0}.flag{color:var(--bad);font-size:12px}.ok{color:var(--ok);font-size:12px}
table{border-collapse:collapse;font-size:12px;width:100%}td,th{border:1px solid var(--line);padding:3px 6px;text-align:left}.wrap{overflow-x:auto}tr.bad{background:rgba(176,0,32,.12)}
pre{white-space:pre-wrap;background:var(--card);padding:10px;border-radius:8px;font-size:12px}h2{margin-top:32px;border-bottom:1px solid var(--line)}
</style></head><body>
<h1>TTS audio lab</h1><p>Voice ${VOICE}. Every clip uses the Live persona as reading directions plus a delimited transcript.</p>
<details><summary>Exact prompt (poem 86021)</summary><pre>${esc(state.prompt?.example)}</pre></details>
<h2>A. Same poem, three models</h2>${sideSections}
<h2>B. One clip, every format</h2>${formats}
<h2>C. Batch: 10 poems</h2>${batchInfo}${batchGrid}
<h2>Cost</h2><div class="wrap"><table><tr><th>Model</th><th>ID</th><th>Per-request $/1M in / out</th><th>Batch $/1M in / out</th><th>Short</th><th>Medium</th><th>Long</th><th>Avg length</th><th>Per 1,000 poems, per-request</th><th>Per 1,000, batch</th><th>Per 1,000 from 2027-01-01</th></tr>${costRows}</table></div>
<p>Per-poem cost = reported input tokens x text price + output tokens x audio price (25 audio tokens/s when not reported). 3.8 prices are the introductory rate through 2026-12-31.</p>
<h2>Sizes</h2><div class="wrap"><table><tr><th>Clip</th><th>WAV</th>${fmtKeys.map((f) => `<th>${fmtName[f]}</th>`).join('')}</tr>${sizeRows}</table></div>
<h2>QA</h2><p>Every 3.8 clip ends with a loud, clipped burst (about 0.3 s after silence); trim the last ~0.4 s before shipping. Median ${state.qaMedianLps} Arabic letters/s. Flags: duration outside 0.65x-1.35x of median rate, leading silence over 1s, trailing over 1.5s, internal over 1.5s (silencedetect -40 dB), abrupt end, clipping.</p>
<div class="wrap"><table><tr><th>Clip</th><th>Dur</th><th>letters/s</th><th>Lead/trail silence</th><th>Longest internal (count)</th><th>Peak</th><th>Clipped</th><th>Tail ratio</th><th>Flags</th></tr>${qaRows}</table></div>
</body></html>`;
  fs.writeFileSync(p('index.html'), html);
  log(`page written; batch WAV ${dropBatchWav ? 'dropped' : 'kept'}`);
}

// ---------------------------------------------------------------- main
const stage = process.argv[2];
fs.mkdirSync(OUT, { recursive: true });
const state = loadState();
const run = {
  poems: async () => stagePoems(state),
  side: () => stageSide(state),
  batch: () => stageBatch(state, process.argv[3]),
  encode: async () => stageEncode(state),
  qa: async () => stageQa(state),
  page: async () => stagePage(state),
};
if (stage === 'all') {
  for (const s of ['poems', 'side', 'batch', 'encode', 'qa', 'page']) await run[s]();
} else if (run[stage]) {
  await run[stage]();
} else {
  console.error(`usage: tts-lab.mjs ${Object.keys(run).join('|')}|all`);
  process.exit(1);
}
log(`gemini POST calls so far: ${state.calls}`);
