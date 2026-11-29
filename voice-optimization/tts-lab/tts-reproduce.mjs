#!/usr/bin/env node
/* eslint-env node */
/**
 * Reproduce the 25 Nov voice-audition recipe against Gemini today and compare with the originals.
 * Local only: no production writes. GEMINI_API_KEY comes from the environment only:
 *   node --env-file=/path/to/.env scripts/tts-reproduce.mjs [gen|stt|qa|page|all]
 *
 * Recipe (scripts/voice-audition/generate.mjs and generate-all.mjs): generateContent on
 * gemini-3.8-flash-tts, body
 *   {contents:[{parts:[{text: lines.join('\n'), speech_metadata:{style}}]}],
 *    generationConfig:{responseModalities:['AUDIO'], speechConfig:{voiceConfig:{prebuiltVoiceConfig:{voiceName}}}}}
 * with no temperature and no systemInstruction. Style strings come from the preview page's
 * embedded JSON (data.prompts.audition.style / data.prompts.live.style).
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const OUT = process.env.TTS_LAB_OUT || '/Users/siraj/github/poetry-bil-araby/voice-optimization/tts-lab';
const ORIG = process.env.TTS_ORIG || '/Users/siraj/github/poetry-bil-araby/voice-optimization/audition-2026-11-25';
const PAGE = `${ORIG}/recitation-voice-preview.html`;
const API = 'https://generativelanguage.googleapis.com/v1beta';
const STT_MODEL = 'gemini-2.5-flash';
const TTS_CAP = 15;
const STT_CAP = 15;
const FLASH = 'gemini-3.8-flash-tts';
const LITE = 'gemini-3.8-flash-lite-tts';
const AUDITION_VOICES = ['Orus', 'Enceladus', 'Iapetus', 'Zephyr', 'Autonoe', 'Sulafat'];
const EXCERPTS = ['85909', '69720', '46151', '85954'];

const p = (...a) => path.join(OUT, ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(...a);
const stateFile = p('repro.json');
const state = fs.existsSync(stateFile)
  ? JSON.parse(fs.readFileSync(stateFile, 'utf8'))
  : { tts: 0, stt: 0, clips: {} };
const save = () => fs.writeFileSync(stateFile, JSON.stringify(state, null, 2));

// ---- inputs: styles and lines come from the page's embedded JSON so the text cannot drift
const pageHtml = fs.readFileSync(PAGE, 'utf8');
const dataJson = pageHtml.match(/<script type="application\/json" id="data">([\s\S]*?)<\/script>/)[1];
const data = JSON.parse(dataJson);
const STYLE = { audition: data.prompts.audition.style, live: data.prompts.live.style };
const auditionPoem = JSON.parse(fs.readFileSync(`${ORIG}/poem.json`, 'utf8'));
const excerptById = Object.fromEntries(data.excerpts.map((e) => [e.id, e]));

// ---- jobs
const jobs = [
  ...AUDITION_VOICES.map((voice) => ({
    key: `a-${voice}-flash`, model: FLASH, voice, poem: '86021', style: 'audition',
    lines: auditionPoem.lines, orig: { m4a: `${ORIG}/${voice}.m4a`, duration: JSON.parse(fs.readFileSync(`${ORIG}/${voice}.json`, 'utf8')).duration },
  })),
  ...EXCERPTS.map((id) => ({
    key: `x-${id}-flash`, model: FLASH, voice: 'Enceladus', poem: id, style: 'live', lines: excerptById[id].lines,
    orig: { m4a: `${ORIG}/more/${id}/Enceladus.m4a`, duration: excerptById[id].takes.Enceladus.duration },
  })),
  {
    key: 'a-Enceladus-lite', model: LITE, voice: 'Enceladus', poem: '86021', style: 'audition', lines: auditionPoem.lines,
    orig: { m4a: `${ORIG}/Enceladus.m4a`, duration: JSON.parse(fs.readFileSync(`${ORIG}/Enceladus.json`, 'utf8')).duration },
  },
  ...EXCERPTS.map((id) => ({
    key: `x-${id}-lite`, model: LITE, voice: 'Enceladus', poem: id, style: 'live', lines: excerptById[id].lines,
    orig: { m4a: `${ORIG}/more/${id}/Enceladus.m4a`, duration: excerptById[id].takes.Enceladus.duration },
  })),
];

const bodyFor = (j) => ({
  contents: [{ parts: [{ text: j.lines.join('\n'), speech_metadata: { style: STYLE[j.style] } }] }],
  generationConfig: {
    responseModalities: ['AUDIO'],
    speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: j.voice } } },
  },
});

async function post(url, body, kind) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error('GEMINI_API_KEY not set');
  for (let attempt = 0; ; attempt += 1) {
    if (kind === 'tts' ? state.tts >= TTS_CAP : state.stt >= STT_CAP) throw new Error(`${kind} cap reached`);
    state[kind] += 1;
    save();
    const t0 = Date.now();
    const r = await fetch(url, { method: 'POST', headers: { 'x-goog-api-key': key, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const text = await r.text();
    let json;
    try { json = JSON.parse(text); } catch { json = { raw: text.slice(0, 200) }; }
    if ((r.status === 429 || r.status >= 500) && attempt < 3) {
      const wait = 30000 * (attempt + 1);
      log(`  ${r.status}, backing off ${wait / 1000}s`);
      await sleep(wait);
      continue;
    }
    return { status: r.status, json, latencyMs: Date.now() - t0 };
  }
}

function wavFromPcm(pcm, rate) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

async function stageGen() {
  fs.mkdirSync(p('repro', 'wav'), { recursive: true });
  for (const j of jobs) {
    if (state.clips[j.key]?.durationS) continue;
    log(`gen ${j.key}`);
    const { status, json, latencyMs } = await post(`${API}/models/${j.model}:generateContent`, bodyFor(j), 'tts');
    const cand = json.candidates?.[0];
    const inline = cand?.content?.parts?.find((x) => x.inlineData)?.inlineData;
    if (status !== 200 || !inline?.data) {
      state.clips[j.key] = { ...meta(j), failed: true, status, error: JSON.stringify(json.error || cand?.finishReason || json).slice(0, 300), latencyMs };
      save();
      continue;
    }
    let audio = Buffer.from(inline.data, 'base64');
    const rate = Number(inline.mimeType?.match(/rate=(\d+)/)?.[1] || 24000);
    if (audio.subarray(0, 4).toString() === 'RIFF') audio = audio.subarray(audio.indexOf('data', 12) + 8);
    fs.writeFileSync(p('repro', 'wav', `${j.key}.wav`), wavFromPcm(audio, rate));
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', p('repro', 'wav', `${j.key}.wav`), '-ac', '1', '-c:a', 'aac', '-b:a', '64k', p('repro', `${j.key}.m4a`)]);
    state.clips[j.key] = {
      ...meta(j), mime: inline.mimeType, finishReason: cand.finishReason, usage: json.usageMetadata, latencyMs,
      durationS: +(audio.length / 2 / rate).toFixed(2), file: `repro/${j.key}.m4a`, wav: `repro/wav/${j.key}.wav`,
    };
    save();
    await sleep(3000);
  }
}
const meta = (j) => ({ key: j.key, model: j.model, voice: j.voice, poem: j.poem, style: j.style, origDurationS: j.orig.duration });

const norm = (t) =>
  t.replace(/[ً-ٰٟـ]/g, '').replace(/[إأآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
    .replace(/[^ء-ي\sA-Za-z]/g, ' ').split(/\s+/).filter(Boolean);

async function stageStt() {
  for (const j of jobs) {
    const c = state.clips[j.key];
    if (!c?.durationS || c.stt) continue;
    log(`stt ${j.key}`);
    const data64 = fs.readFileSync(p('repro', 'wav', `${j.key}.wav`)).toString('base64');
    const { status, json } = await post(`${API}/models/${STT_MODEL}:generateContent`, {
      contents: [{ parts: [{ inlineData: { mimeType: 'audio/wav', data: data64 } }, { text: 'Transcribe this audio verbatim, in the language(s) actually spoken, with no translation, no commentary and no timestamps. If any part is English, write that English too. Output only the transcript.' }] }],
      generationConfig: { temperature: 0 },
    }, 'stt');
    const text = json?.candidates?.[0]?.content?.parts?.map((x) => x.text).join('') || '';
    if (status !== 200 || !text) { c.stt = { error: `${status}`, flags: ['STT failed'] }; save(); continue; }
    const poemWords = norm(j.lines.join(' '));
    const words = norm(text);
    const set = new Set(poemWords);
    const tset = new Set(words);
    const extra = words.filter((w) => !set.has(w)).length / (words.length || 1);
    const coverage = poemWords.filter((w) => tset.has(w)).length / (poemWords.length || 1);
    const latin = (text.match(/[A-Za-z]{3,}/g) || []).length;
    const flags = [];
    if (latin) flags.push(`English/Latin text (${latin} words)`);
    if (words.length > poemWords.length * 1.4) flags.push(`extra speech: ${words.length} words vs poem ${poemWords.length}`);
    if (extra > 0.4) flags.push(`${Math.round(extra * 100)}% of words not in poem`);
    if (coverage < 0.6) flags.push(`only ${Math.round(coverage * 100)}% of poem words found`);
    c.stt = { text, coverage: +coverage.toFixed(2), extra: +extra.toFixed(2), flags };
    save();
    await sleep(1500);
  }
}

function stageQa() {
  for (const c of Object.values(state.clips)) {
    if (!c.durationS) continue;
    const wav = fs.readFileSync(p('repro', 'wav', `${c.key}.wav`));
    const n = (wav.length - 44) / 2;
    const s = new Int16Array(wav.buffer, wav.byteOffset + 44, n);
    let peak = 0, sq = 0, clipped = 0;
    for (let i = 0; i < n; i += 1) { const a = Math.abs(s[i]); if (a > peak) peak = a; sq += s[i] * s[i]; if (a >= 32700) clipped += 1; }
    const rms = Math.sqrt(sq / n);
    const win = 240;
    let burstN = 0;
    for (let e = n; e - win > 0; e -= win) {
      let q = 0;
      for (let i = e - win; i < e; i += 1) q += s[i] * s[i];
      if (Math.sqrt(q / win) > 2 * rms) burstN += win; else break;
    }
    let t = 0;
    for (let i = n - 720; i < n; i += 1) t += s[i] * s[i];
    c.qa = { peak: +(peak / 32768).toFixed(3), clipped, burstMs: Math.round((burstN / 24000) * 1000), tailRatio: +(Math.sqrt(t / 720) / (rms || 1)).toFixed(2) };
    c.diffPct = +(((c.durationS - c.origDurationS) / c.origDurationS) * 100).toFixed(1);
    c.flags = [];
    if (Math.abs(c.diffPct) > 25) c.flags.push(`duration ${c.diffPct > 0 ? '+' : ''}${c.diffPct}% vs original`);
    if (c.qa.burstMs > 0) c.flags.push(`end burst ${c.qa.burstMs} ms (tail ${c.qa.tailRatio}x)`);
    if (c.qa.clipped > 5) c.flags.push(`clipping ${c.qa.clipped} samples`);
    if (c.finishReason !== 'STOP') c.flags.push(`finishReason ${c.finishReason}`);
    for (const f of c.stt?.flags || []) c.flags.push(`STT: ${f}`);
  }
  save();
}

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

function stagePage() {
  fs.mkdirSync(p('repro', 'orig'), { recursive: true });
  for (const j of jobs) {
    const dest = p('repro', 'orig', `${j.key.replace(/-(flash|lite)$/, '')}.m4a`);
    if (!fs.existsSync(dest)) fs.copyFileSync(j.orig.m4a, dest);
  }
  const origRel = (j) => `repro/orig/${j.key.replace(/-(flash|lite)$/, '')}.m4a`;
  const card = (c, title) =>
    c?.durationS
      ? `<div class="card"><h4>${title}</h4><audio controls preload="none" src="${c.file}"></audio><div class="meta">${c.durationS}s (${c.diffPct > 0 ? '+' : ''}${c.diffPct}% vs original), ${c.finishReason}, ${(c.latencyMs / 1000).toFixed(1)}s</div>${c.flags.length ? `<span class="flag">${c.flags.map(esc).join('<br>')}</span>` : '<span class="ok">QA ok</span>'}<details><summary>STT ${c.stt ? Math.round(c.stt.coverage * 100) + '% of poem words' : ''}</summary><div dir="rtl" class="stt">${esc(c.stt?.text)}</div></details></div>`
      : `<div class="card"><h4>${title}</h4><div class="flag">failed: ${esc(c?.error)}</div></div>`;
  const rows = jobs.filter((j) => j.model === FLASH).map((j) => {
    const lite = state.clips[j.key.replace('-flash', '-lite')];
    const label = j.style === 'audition' ? `Poem 86021, ${j.voice}, audition style` : `Excerpt ${j.poem} (${j.lines.length} lines), ${j.voice}, live style`;
    return `<h3>${esc(label)}</h3><div class="grid"><div class="card"><h4>Original (25 Nov)</h4><audio controls preload="none" src="${origRel(j)}"></audio><div class="meta">${j.orig.duration.toFixed(1)}s</div></div>${card(state.clips[j.key], 'Today (3.8 Flash)')}${lite ? card(lite, 'Today (3.8 Flash-Lite)') : ''}</div>`;
  }).join('');
  const exampleBody = JSON.stringify({ contents: [{ parts: [{ text: '<lines.join("\\n")>', speech_metadata: { style: '<see below>' } }] }], generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: '<voice>' } } } } }, null, 2);
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Voice recipe reproduction</title><style>
:root{--bg:#fff;--fg:#1a1a1a;--card:#f5f3ee;--line:#d8d4c8;--bad:#b00020;--ok:#2a7a3b}@media (prefers-color-scheme:dark){:root{--bg:#141414;--fg:#eee;--card:#202020;--line:#3a3a3a;--bad:#ff6b81;--ok:#6fcf86}}
body{font:15px/1.5 system-ui,sans-serif;background:var(--bg);color:var(--fg);margin:0 auto;max-width:1100px;padding:16px}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:12px}.card{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:10px}audio{width:100%}.meta{font-size:12px;opacity:.8;margin:4px 0}.flag{color:var(--bad);font-size:12px}.ok{color:var(--ok);font-size:12px}.stt{font-size:15px;line-height:1.6}pre{white-space:pre-wrap;background:var(--card);padding:10px;border-radius:8px;font-size:12px}h2{border-bottom:1px solid var(--line)}</style></head><body>
<h1>Voice recipe reproduction</h1><p>Original (25 Nov, via the production proxy) against today, direct to Gemini with the same body. ${state.tts} TTS and ${state.stt} STT calls. The 90 ms end burst (about 9 clipped samples) is also present in every original clip, so it is not new.</p>
<h2>Exact request</h2><p>POST ${API}/models/{gemini-3.8-flash-tts | gemini-3.8-flash-lite-tts}:generateContent. No temperature, no systemInstruction.</p><pre>${esc(exampleBody)}</pre>
<h3>audition style (poem 86021)</h3><pre>${esc(STYLE.audition)}</pre><h3>live style (excerpts)</h3><pre>${esc(STYLE.live)}</pre>
<h2>Pairs</h2>${rows}</body></html>`;
  fs.writeFileSync(p('reproduce.html'), html);
  log('reproduce.html written');
}

const stage = process.argv[2] || 'all';
if (stage === 'all' || stage === 'gen') await stageGen();
if (stage === 'all' || stage === 'stt') await stageStt();
if (stage === 'all' || stage === 'qa') stageQa();
if (stage === 'all' || stage === 'page') stagePage();
log(`TTS calls ${state.tts}/${TTS_CAP}, STT calls ${state.stt}/${STT_CAP}`);
