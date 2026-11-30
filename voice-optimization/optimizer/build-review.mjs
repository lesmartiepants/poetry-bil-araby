#!/usr/bin/env node
/**
 * Build a blind review page from a round manifest.
 *   node voice-optimization/optimizer/build-review.mjs --track A --round 1 [--dir <run dir>] [--mode pairwise|stars]
 * pairwise (default): A-vs-B comparisons from a balanced schedule, reference hidden in the pool as candidate 'ref'.
 * Writes <run dir>/review.html: per poem, the liked reference clip first, then that poem's candidate
 * takes unlabelled and shuffled (fixed seed, stable order). The take -> candidate key is hidden in the
 * page data and only comes back out in the copied JSON. Self-contained apart from the audio files.
 */
import fs from 'node:fs';
import path from 'node:path';
import { RUNS, MAIN_VO } from './lib/config.mjs';
import { loadPoems, loadPoemsFile } from './lib/poems.mjs';
import { schedulePairs, scheduleBalanced, pairwiseHtml, mulberry } from './lib/pairwise.mjs';
import { shipHtml } from './lib/shipreview.mjs';
import { pairwiseHtmlV2 } from './lib/pairwise2.mjs';

const argv = process.argv.slice(2);
const opt = (n, d) => {
  const i = argv.indexOf(`--${n}`);
  return i >= 0 ? argv[i + 1] : d;
};
const mode = opt('mode', 'pairwise'); // pairwise (default) or stars
if (!['pairwise', 'stars', 'ship', 'live-compare'].includes(mode)) throw new Error('--mode must be pairwise, stars, ship or live-compare');
const track = opt('track');
const round = Number(opt('round'));
const dir = opt('dir') || path.join(RUNS, `${track}-r${round}`);
const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
const refs = mode === 'live-compare' ? [] : JSON.parse(fs.readFileSync(path.join(MAIN_VO, 'references.json'), 'utf8')).clips;
const T = manifest.track || track;
const R = manifest.round ?? round;

// seeded shuffle (mulberry32 over an FNV hash of "track-round") so the order never changes between builds
function rng(seedStr) {
  let h = 2166136261;
  for (const ch of seedStr) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return () => {
    h = (h + 0x6d2b79f5) >>> 0;
    let t = h;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// live-compare (B-r1): fixed pairs, 3.1 take t against 3.8 take t for every (poem, voice), sides and order shuffled with a fixed seed,
// model hidden in the page. Every take is kept (the user rates everything). Optional stored production clip per (poem, voice)
// from <run dir>/refs.json ({"poemId|voice": {file, label}}).
if (mode === 'live-compare') {
  const poemsLC = loadPoemsFile(path.join(path.dirname(new URL(import.meta.url).pathname), 'live-compare-poems.json'));
  const refMap = fs.existsSync(path.join(dir, 'refs.json')) ? JSON.parse(fs.readFileSync(path.join(dir, 'refs.json'), 'utf8')) : {};
  const rLC = mulberry(`${T}-${R}-live-compare`);
  const items = {};
  const byId = Object.fromEntries(manifest.takes.map((t) => [t.takeId, t]));
  const groupsLC = manifest.poems.map((poemId) => {
    const comps = [];
    for (const voice of manifest.voices) for (const take of [1, 2]) {
      const t31 = manifest.takes.find((t) => t.candidateId === 'live31' && String(t.poemId) === poemId && t.voice === voice && t.take === take);
      const t38 = manifest.takes.find((t) => t.candidateId === 'live38' && String(t.poemId) === poemId && t.voice === voice && t.take === take);
      if (!t31?.file || !t38?.file) { console.error(`missing audio for ${poemId} ${voice} t${take}`); continue; }
      for (const t of [t31, t38]) items[t.takeId] = { src: encodeURIComponent(t.file), cand: t.candidateId, model: t.model, voice, poemId, take: t.take };
      const [a, b] = rLC() < 0.5 ? [t31, t38] : [t38, t31];
      const rf = refMap[`${poemId}|${voice}`];
      comps.push({ id: `${a.takeId}~${b.takeId}`, a: a.takeId, b: b.takeId, voice, ...(rf && fs.existsSync(path.join(dir, rf.file)) ? { ref: { src: encodeURIComponent(rf.file), label: rf.label || 'stored recording' } } : {}) });
    }
    for (let i = comps.length - 1; i > 0; i -= 1) { const j = Math.floor(rLC() * (i + 1)); [comps[i], comps[j]] = [comps[j], comps[i]]; }
    return { poemId, title: poemsLC[poemId]?.title || '', poet: poemsLC[poemId]?.poet || '', lines: poemsLC[poemId].lines, english: poemsLC[poemId].english || [], comps };
  });
  const lcData = { round: R, track: T, saveId: `${T}-r${R}`, groups: groupsLC, items };
  const out = path.join(dir, 'review.html');
  fs.writeFileSync(out, pairwiseHtmlV2(lcData));
  const missingLC = Object.values(items).map((i) => i.src).concat(groupsLC.flatMap((g) => g.comps.map((c) => c.ref?.src).filter(Boolean))).filter((s) => !fs.existsSync(path.join(dir, decodeURIComponent(s))));
  console.log(`${out}: ${groupsLC.map((g) => `${g.poemId}=${g.comps.length} comparisons`).join(', ')}, ${groupsLC.flatMap((g) => g.comps).filter((c) => c.ref).length} with a reference clip, ${missingLC.length} unresolved audio paths`);
  if (missingLC.length) { console.error(missingLC.join('\n')); process.exit(1); }
  process.exit(0);
}
const rand = rng(`${T}-${R}`);
// round 2 (poemMeta present): takes that failed a gate stay out of the review
// Suspected STT false positives: a take whose ONLY problem is 'missing lines' (STT said so, nothing else failed) and whose
// duration is >= 0.9x the median passing duration for its poem is kept in the review and marked gateSuspect (hidden on the page).
const suspectMin = Number(opt('suspect-min', 0.9)); // round 5: 0.9 of the passing median; round 6: --suspect-min 0.85 --suspect-base all
const suspectBase = opt('suspect-base', 'passing');
if (manifest.poemMeta) {
  const med = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
  for (const t of manifest.takes) {
    delete t.gateSuspect;
    if (t.pass || !t.gates || !t.durationS || !t.file) continue;
    const g = t.gates;
    const onlyMissing = g.length?.pass && g.refusal?.pass && (g.stt?.flags || []).length > 0 && g.stt.flags.every((f) => /^missing lines/.test(f)) && (g.cutoff?.reasons || []).every((r) => r === 'last line not in transcript');
    const sibs = manifest.takes.filter((x) => (suspectBase === 'all' || x.pass) && String(x.poemId) === String(t.poemId) && x.durationS);
    const m = med(sibs.map((x) => x.durationS));
    if (onlyMissing && m && t.durationS >= suspectMin * m) t.gateSuspect = true;
  }
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2));
}
const takes = manifest.takes.filter((t) => t.file && fs.existsSync(path.join(dir, t.file)) && (!manifest.poemMeta || t.pass || t.gateSuspect));
const sorted = [...takes].sort((a, b) => a.takeId.localeCompare(b.takeId)); // deterministic input order
for (let i = sorted.length - 1; i > 0; i -= 1) {
  const j = Math.floor(rand() * (i + 1));
  [sorted[i], sorted[j]] = [sorted[j], sorted[i]];
}
sorted.forEach((t, i) => {
  t.label = `Take ${i + 1}`;
});

const poemIds = [...new Set(sorted.map((t) => String(t.poemId)))];
const poemsFile = opt('poems-file');
const { poems: oldPoems } = loadPoems([...new Set(poemIds)]);
const poems = { ...oldPoems, ...(manifest.poemMeta && poemsFile ? loadPoemsFile(poemsFile) : {}) };
const rel = (abs) => path.relative(dir, abs).split(path.sep).map(encodeURIComponent).join('/');

function pickRef(poemId, voice) {
  const liked = refs.filter((r) => String(r.poemId) === String(poemId) && r.label === 'liked');
  return liked.find((r) => r.voice === voice) || liked[0] || null;
}

const groups = poemIds.map((id) => {
  const voice = sorted.find((t) => String(t.poemId) === id).voice;
  const ref = pickRef(id, voice);
  const refAbs = ref ? path.join(MAIN_VO, ref.audio) : null;
  return {
    poemId: id,
    title: poems[id]?.title || '',
    lines: poems[id]?.lines || [],
    english: poems[id]?.english || [],
    ref: ref && fs.existsSync(refAbs) ? { src: rel(refAbs), voice: ref.voice, exact: ref.voice === voice, label: ref.id } : null,
    takes: sorted.filter((t) => String(t.poemId) === id).map((t) => ({ takeId: t.takeId, label: t.label, src: encodeURIComponent(t.file), voice: t.voice, dur: t.durationS })),
  };
});
const key = Object.fromEntries(sorted.map((t) => [t.takeId, t.candidateId]));
const data = { round: R, track: T, groups, key };

const starsHtml = () => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Voice review ${T}-r${R}</title><style>
:root{--bg:#121212;--card:#1d1d1d;--line:#333;--fg:#eee;--dim:#9a9a9a;--acc:#e0b84c;--bad:#ff6b6b;--ok:#6fcf86}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.5 system-ui,sans-serif;padding:16px;max-width:760px;margin:0 auto}
h1{font-size:20px;margin:0 0 4px}h2{font-size:17px;margin:28px 0 6px;border-bottom:1px solid var(--line);padding-bottom:4px}.sub{color:var(--dim);font-size:13px}
.poem{direction:rtl;font:20px/1.9 'Amiri','Noto Naskh Arabic',serif;background:var(--card);border-radius:8px;padding:10px 14px;margin:8px 0}
.card{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:10px 12px;margin:10px 0}.card.ref{border-color:var(--acc)}.card.rej{opacity:.55}
.card h3{margin:0 0 6px;font-size:14px;display:flex;justify-content:space-between;gap:8px}audio{width:100%;height:40px}
.row{display:flex;gap:8px;margin-top:8px;align-items:center}button{font:inherit;background:#262626;color:var(--fg);border:1px solid var(--line);border-radius:8px;padding:8px 14px;min-height:40px;cursor:pointer}
button.on.star{background:var(--acc);color:#111;border-color:var(--acc)}button.on.rej{background:var(--bad);color:#111;border-color:var(--bad)}
input.note{flex:1;min-width:0;background:#111;color:var(--fg);border:1px solid var(--line);border-radius:8px;padding:8px;font:inherit;min-height:40px}
.bar{position:sticky;bottom:0;background:var(--bg);padding:10px 0;border-top:1px solid var(--line);margin-top:20px;display:flex;gap:10px;align-items:center}
#copy{background:var(--acc);color:#111;border-color:var(--acc);font-weight:600}#msg{color:var(--ok);font-size:13px}.dim{color:var(--dim)}
</style></head><body>
<h1>Voice review, track ${T} round ${R}</h1><div class="sub">Reference first (the clip you liked), then unlabelled takes in a fixed shuffled order. Star the good ones, reject the bad, add a note, then copy.</div>
<div id="app"></div>
<div class="bar"><button id="copy">Copy results JSON</button><span id="msg"></span></div>
<script>
const D=${JSON.stringify(data).replace(/</g, '\\u003c')};
const KEY='review-'+D.track+'-'+D.round;
let st={};try{st=JSON.parse(localStorage.getItem(KEY)||'{}')}catch(e){}
const save=()=>{try{localStorage.setItem(KEY,JSON.stringify(st))}catch(e){}};
const el=(t,c,txt)=>{const e=document.createElement(t);if(c)e.className=c;if(txt!=null)e.textContent=txt;return e};
const app=document.getElementById('app');
for(const g of D.groups){
  app.append(el('h2','','Poem '+g.poemId+(g.title?' - '+g.title:'')));
  const p=el('div','poem');p.textContent=g.lines.join('\\n');p.style.whiteSpace='pre-line';app.append(p);
  if(g.ref){const c=el('div','card ref');c.append(el('h3','','Reference (liked)'));
    const s=el('span','dim',g.ref.voice+(g.ref.exact?'':' (other voice, same poem)'));c.firstChild.append(s);
    const a=el('audio');a.controls=true;a.preload='none';a.src=g.ref.src;c.append(a);app.append(c)}
  else{app.append(el('div','sub','No liked reference clip for this poem.'))}
  for(const t of g.takes){
    const s=st[t.takeId]||(st[t.takeId]={star:false,reject:false,note:''});
    const c=el('div','card'+(s.reject?' rej':''));
    const h=el('h3','',t.label);h.append(el('span','dim',t.voice+(t.dur?' - '+t.dur+'s':'')));c.append(h);
    const a=el('audio');a.controls=true;a.preload='none';a.src=t.src;c.append(a);
    const r=el('div','row');
    const sb=el('button','star'+(s.star?' on':''),'Star'),rb=el('button','rej'+(s.reject?' on':''),'Reject');
    const n=el('input','note');n.placeholder='note';n.value=s.note;
    sb.onclick=()=>{s.star=!s.star;sb.classList.toggle('on',s.star);save()};
    rb.onclick=()=>{s.reject=!s.reject;rb.classList.toggle('on',s.reject);c.classList.toggle('rej',s.reject);save()};
    n.oninput=()=>{s.note=n.value;save()};
    r.append(sb,rb,n);c.append(r);app.append(c);
  }
}
document.getElementById('copy').onclick=async()=>{
  const ratings=Object.keys(D.key).map(id=>{const s=st[id]||{};return{takeId:id,candidateId:D.key[id],star:!!s.star,reject:!!s.reject,note:s.note||''}});
  const txt=JSON.stringify({round:D.round,track:D.track,ratings},null,2);
  const m=document.getElementById('msg');
  try{await navigator.clipboard.writeText(txt);m.textContent='Copied '+ratings.length+' ratings'}
  catch(e){const ta=el('textarea');ta.value=txt;document.body.append(ta);ta.select();try{document.execCommand('copy');m.textContent='Copied '+ratings.length+' ratings'}catch(_){m.textContent='Copy failed, see console';console.log(txt)}ta.remove()}
};
</script></body></html>`;
// pairwise: per poem the pool is the take set plus the hidden liked reference (candidate 'ref')
const factorial = !!manifest.poemMeta; // round 2 style: voice x temperature pool, no reference clip
const tempLabel = (t) => (t == null ? 'default' : String(t));
const pwData = {
  round: R,
  track: T,
  groups: groups.map((g) => {
    const meta = manifest.poemMeta?.[g.poemId] || {};
    const items = g.takes.map((t) => {
      const full = sorted.find((x) => x.takeId === t.takeId);
      return { id: t.takeId, cand: key[t.takeId], src: t.src, ...(factorial ? { voice: full.voice, temp: tempLabel(full.temperature) } : {}) };
    });
    if (g.ref && !factorial) items.push({ id: `ref-${g.poemId}`, cand: 'ref', src: g.ref.src });
    const sched = factorial ? scheduleBalanced : schedulePairs;
    const pairs = sched(items, `${T}-${R}-${g.poemId}`).map(([x, y]) => [x.id, y.id]);
    return { poemId: g.poemId, title: g.title, mood: meta.mood || '', moodGroup: meta.moodGroup || '', lines: g.lines, english: g.english || [], items, pairs };
  }),
};
// ship mode (round 3): per poem, every passing take shuffled and unlabelled, with a big Ship it Yes/No on each
function shipData() {
  // poems in the order of the poems file (object keys would sort numerically)
  const fileOrder = poemsFile ? JSON.parse(fs.readFileSync(poemsFile, 'utf8')).poems.map((p) => String(p.id)) : Object.keys(manifest.poemMeta || {});
  const order = fileOrder.filter((id) => poemIds.includes(id));
  return {
    round: R,
    track: T,
    skipDefault: opt('skip-default', 'on') !== 'off',
    groups: order.map((id) => {
      const rand = mulberry(`${T}-${R}-${id}-ship`);
      const ts = sorted.filter((t) => String(t.poemId) === id).map((t) => ({ id: t.takeId, src: encodeURIComponent(t.file), arm: t.arm || t.candidateId, voice: t.voice, temp: t.temperature == null ? 'default' : String(t.temperature), model: t.model, via: t.via || 'rest', take: t.take, suspect: !!t.gateSuspect }));
      // same-arm takes sit next to each other; the arm order is shuffled per poem with a fixed seed
      const armsList = [...new Set(ts.map((t) => t.arm))].sort();
      for (let i = armsList.length - 1; i > 0; i -= 1) {
        const k = Math.floor(rand() * (i + 1));
        [armsList[i], armsList[k]] = [armsList[k], armsList[i]];
      }
      ts.sort((x, y) => armsList.indexOf(x.arm) - armsList.indexOf(y.arm) || x.take - y.take);
      const meta = manifest.poemMeta[id] || {};
      return { poemId: id, title: poems[id]?.title || '', poet: poems[id]?.poet || '', feeling: meta.feeling || meta.mood || '', lines: g_lines(id), english: poems[id]?.english || [], takes: ts };
    }),
  };
}
const g_lines = (id) => poems[id]?.lines || [];
const html = mode === 'stars' ? starsHtml() : mode === 'ship' ? shipHtml(shipData()) : pairwiseHtml(pwData);
const out = path.join(dir, 'review.html');
fs.writeFileSync(out, html);
// verify every audio path resolves
const missing = [];
if (mode === 'ship') console.log(`ship: ${shipData().groups.map((g) => `${g.poemId}=${g.takes.length} clips`).join(', ')}`);
if (mode === 'pairwise') console.log(`pairwise: ${pwData.groups.map((g) => `${g.poemId}=${g.items.length} clips/${g.pairs.length} pairs`).join(', ')}`);
for (const g of groups) for (const s of [g.ref?.src, ...g.takes.map((t) => t.src)].filter(Boolean)) if (!fs.existsSync(path.join(dir, decodeURIComponent(s)))) missing.push(s);
console.log(`${out}: ${takes.length} takes, ${groups.length} poems, ${groups.filter((g) => g.ref).length} references, ${missing.length} unresolved audio paths`);
if (missing.length) {
  console.error(missing.join('\n'));
  process.exit(1);
}
