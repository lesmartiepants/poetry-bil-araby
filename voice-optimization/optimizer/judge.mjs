// Scorer 2: Gemini audio judge, calibrated against the user's labels.
// Run: node --env-file=/Users/siraj/github/poetry-bil-araby/.env judge.mjs [--model name] [--dry]
// Never logs the API key. Hard cap of CAP generateContent attempts across both variants (resumes from judge-raw.jsonl).
import fs from 'node:fs';
import path from 'node:path';

const ROOT = '/Users/siraj/github/poetry-bil-araby/voice-optimization';
const WAV = `${ROOT}/optimizer/runs/calibration/wav`;
const OUT = `${ROOT}/optimizer/runs/scorers`;
const RAW = `${OUT}/judge-raw.jsonl`;
const CAP = 120;
const SEED = 20261129;
const MODEL = (process.argv.includes('--model') ? process.argv[process.argv.indexOf('--model') + 1] : 'gemini-3.1-pro-preview');
const DRY = process.argv.includes('--dry');
const KEY = process.env.GEMINI_API_KEY;
if (!KEY) { console.error('GEMINI_API_KEY missing'); process.exit(1); }
const redact = (s) => String(s).replaceAll(KEY, '[redacted]').replace(/key=[^&\s"']+/g, 'key=[redacted]');
fs.mkdirSync(OUT, { recursive: true });

function mulberry32(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const rnd = mulberry32(SEED);
const shuffle = (a) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

const clips = JSON.parse(fs.readFileSync(`${ROOT}/references.json`, 'utf8')).clips.filter((c) => c.model.includes('3.8'));
const byPoem = {};
for (const c of clips) (byPoem[c.poemId] ||= []).push(c);

// all pairs, then 6 per poem (30 total => 120 calls)
const QUOTA = { 46151: 5, 85909: 5, 69720: 6, 85954: 6, 86021: 7 }; // 29 pairs => 116 calls, 4 spare for retries
const pairs = [];
for (const [pid, cl] of Object.entries(byPoem).sort()) {
  const L = cl.filter((c) => c.label === 'liked'), N = cl.filter((c) => c.label !== 'liked');
  const all = [];
  for (const l of L) for (const n of N) all.push({ pid, liked: l.id, notPicked: n.id });
  const pick = shuffle(all).slice(0, QUOTA[pid]);
  for (const p of pick) {
    const refs = L.filter((l) => l.id !== p.liked);
    p.ref = refs[Math.floor(rnd() * refs.length)].id; // other liked clip, always a different voice within a poem
    pairs.push(p);
  }
}
const totalPairsAvail = Object.values(byPoem).reduce((s, cl) => s + cl.filter((c) => c.label === 'liked').length * cl.filter((c) => c.label !== 'liked').length, 0);

const PROMPT_REF = `You are an expert listener of classical Arabic poetry recitation. You will hear three recordings of the same poem, each read by a different synthetic voice.
First audio: REFERENCE, a recitation whose style the listener loves.
Second audio: Clip A. Third audio: Clip B.
Decide which of A and B is delivered MORE LIKE THE REFERENCE in recitation style: pacing, how line endings are handled, breath, gravity and emotional weight. Ignore voice timbre and gender; do not choose by how similar the voice sounds.
Answer with strict JSON only: {"winner":"A" or "B","confidence":number 0-1,"reasons":[up to 3 short strings]}`;
const PROMPT_NOREF = `You are an expert listener of classical Arabic poetry recitation. You will hear two recordings of the same poem, each read by a different synthetic voice.
First audio: Clip A. Second audio: Clip B.
Which is the more compelling classical Arabic poetry recitation? Consider pacing, line endings, breath, gravity and emotional weight. Ignore voice timbre and gender.
Answer with strict JSON only: {"winner":"A" or "B","confidence":number 0-1,"reasons":[up to 3 short strings]}`;

const schema = { type: 'OBJECT', properties: { winner: { type: 'STRING', enum: ['A', 'B'] }, confidence: { type: 'NUMBER' }, reasons: { type: 'ARRAY', items: { type: 'STRING' } } }, required: ['winner', 'confidence', 'reasons'] };
const b64 = (id) => fs.readFileSync(`${WAV}/${id}.wav`).toString('base64');
const aud = (id) => ({ inline_data: { mime_type: 'audio/wav', data: b64(id) } });

// job list
const jobs = [];
for (const p of pairs) for (const variant of ['ref', 'noref']) for (const order of ['AB', 'BA']) {
  const A = order === 'AB' ? p.liked : p.notPicked, B = order === 'AB' ? p.notPicked : p.liked;
  jobs.push({ key: `${variant}|${p.pid}|${p.liked}|${p.notPicked}|${order}`, variant, order, ...p, A, B });
}
console.log(`pairs available ${totalPairsAvail}, sampled ${pairs.length}, jobs ${jobs.length}, cap ${CAP}, model ${MODEL}`);
if (DRY) { console.log(JSON.stringify(pairs)); process.exit(0); }

const done = new Map();
let attempts = 0;
if (fs.existsSync(RAW)) for (const l of fs.readFileSync(RAW, 'utf8').split('\n').filter(Boolean)) { const r = JSON.parse(l); attempts++; if (r.parsed) done.set(r.key, r); }

async function call(job) {
  const parts = job.variant === 'ref'
    ? [{ text: PROMPT_REF }, { text: 'REFERENCE:' }, aud(job.ref), { text: 'Clip A:' }, aud(job.A), { text: 'Clip B:' }, aud(job.B)]
    : [{ text: PROMPT_NOREF }, { text: 'Clip A:' }, aud(job.A), { text: 'Clip B:' }, aud(job.B)];
  const body = { contents: [{ role: 'user', parts }], generationConfig: { temperature: 0, maxOutputTokens: 8192, responseMimeType: 'application/json', responseSchema: schema } };
  for (const wait of [5, 10, 20, null]) {
    if (attempts >= CAP) return 'CAP';
    attempts++;
    let rec = { key: job.key, ts: new Date().toISOString(), model: MODEL };
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': KEY }, body: JSON.stringify(body) });
      const txt = await r.text();
      rec.status = r.status;
      if (r.status === 429 && wait !== null) { rec.error = '429'; fs.appendFileSync(RAW, JSON.stringify(rec) + '\n'); await new Promise((s) => setTimeout(s, wait * 1000)); continue; }
      let j; try { j = JSON.parse(txt); } catch { j = null; }
      rec.usage = j?.usageMetadata; rec.raw = redact(txt).slice(0, 4000);
      const t = j?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') ?? '';
      try { rec.parsed = JSON.parse(t); } catch { rec.error = `unparseable (status ${r.status})`; }
    } catch (e) { rec.error = redact(e.message); }
    fs.appendFileSync(RAW, JSON.stringify(rec) + '\n');
    if (rec.parsed) { done.set(job.key, rec); return 'OK'; }
    return 'FAIL';
  }
}

const LIMIT = process.argv.includes('--limit') ? +process.argv[process.argv.indexOf('--limit') + 1] : Infinity; // smoke test
const todo = jobs.filter((j) => !done.has(j.key)).slice(0, LIMIT);
let idx = 0, stopped = false, fails = 0;
await Promise.all([0, 1, 2].map(async () => {
  while (!stopped && idx < todo.length) {
    const j = todo[idx++];
    const r = await call(j);
    if (r === 'CAP') stopped = true; else if (r === 'FAIL') fails++;
  }
}));
console.log(`attempts ${attempts}/${CAP}, done ${done.size}/${jobs.length}, failed ${fails}`);

// ---- analysis ----
const rng = mulberry32(7);
function boot(v) { const s = []; for (let i = 0; i < 10000; i++) { let t = 0; for (let k = 0; k < v.length; k++) t += v[Math.floor(rng() * v.length)]; s.push(t / v.length); } s.sort((a, b) => a - b); return [s[250], s[9749]]; }
const res = { model: MODEL, sampled_pairs: pairs.length, pairs_available: totalPairsAvail, attempts, variants: {} };
const likedWon = (rec, job) => (rec.parsed.winner === 'A') === (job.order === 'AB'); // liked is A in AB
for (const variant of ['ref', 'noref']) {
  const per = [];
  for (const p of pairs) {
    const o = ['AB', 'BA'].map((order) => { const j = jobs.find((x) => x.key === `${variant}|${p.pid}|${p.liked}|${p.notPicked}|${order}`); const r = done.get(j.key); return r ? { lw: likedWon(r, j), conf: r.parsed.confidence } : null; });
    if (!o[0] || !o[1]) continue;
    per.push({ ...p, abLiked: o[0].lw, baLiked: o[1].lw, decided: o[0].lw === o[1].lw, likedWins: o[0].lw === o[1].lw ? (o[0].lw ? 1 : 0) : 0.5, positionA: [o[0].lw ? 'liked' : 'not', o[1].lw ? 'not' : 'liked'] });
  }
  const dec = per.filter((x) => x.decided);
  const dv = dec.map((x) => x.likedWins), av = per.map((x) => x.likedWins);
  const m = (a) => a.length ? a.reduce((s, x) => s + x, 0) / a.length : null;
  const first = done.size ? [...done.values()].filter((r) => r.key.startsWith(variant)) : [];
  const aWins = first.filter((r) => r.parsed.winner === 'A').length;
  res.variants[variant] = { n_pairs_complete: per.length, n_decided: dec.length, fraction_decided: per.length ? dec.length / per.length : null,
    agreement_decided: m(dv), ci95_decided: dv.length ? boot(dv) : null, agreement_undecided_half: m(av), ci95_undecided_half: av.length ? boot(av) : null,
    picks_A_fraction_over_all_calls: first.length ? aWins / first.length : null, pairs: per };
  // per-poem for favourites context
}
// usage / reasons
let inT = 0, outT = 0, thT = 0;
const words = {};
for (const r of done.values()) { inT += r.usage?.promptTokenCount || 0; outT += r.usage?.candidatesTokenCount || 0; thT += r.usage?.thoughtsTokenCount || 0; }
for (const variant of ['ref', 'noref']) {
  const cnt = {};
  for (const r of done.values()) if (r.key.startsWith(variant)) for (const t of r.parsed.reasons || []) { const k = t.toLowerCase().replace(/[^a-z\s-]/g, '').trim(); const toks = ['pacing', 'pace', 'breath', 'pause', 'line ending', 'gravity', 'emotion', 'rhythm', 'tempo', 'cadence', 'intonation', 'energy', 'monoton', 'expressive', 'drama', 'melod', 'slow', 'fast', 'rushed', 'solemn', 'weight', 'tone', 'articulation', 'fluid', 'natural']; for (const w of toks) if (k.includes(w)) cnt[w] = (cnt[w] || 0) + 1; }
  words[variant] = Object.entries(cnt).sort((a, b) => b[1] - a[1]).slice(0, 10);
}
res.tokens = { prompt: inT, output: outT, thoughts: thT };
res.reason_keywords = words;
res.sample_reasons = [...done.values()].slice(0, 12).map((r) => ({ key: r.key, winner: r.parsed.winner, conf: r.parsed.confidence, reasons: r.parsed.reasons }));
fs.writeFileSync(`${OUT}/judge-results.json`, JSON.stringify(res, null, 1));
console.log(JSON.stringify({ ...res, variants: Object.fromEntries(Object.entries(res.variants).map(([k, v]) => [k, { ...v, pairs: undefined }])), sample_reasons: undefined }, null, 1));
