// Pairwise review helpers: a balanced comparison schedule, and the page template.
export function mulberry(seedStr) {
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

const shuffle = (arr, rand) => {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

/**
 * Balanced schedule for one poem. items: [{id, cand}]. Union of two random Hamiltonian cycles, so every
 * item appears 4 times and the graph is connected: about 2n comparisons. Among several seeded tries we
 * keep the one with the fewest repeated pairs, then the fewest same-candidate pairs (least informative).
 * Sides are randomised. Small pools (n<=3) just get all pairs. Returns [[itemA, itemB], ...].
 */
export function schedulePairs(items, seed) {
  const n = items.length;
  if (n < 2) return [];
  const rand = mulberry(seed);
  const flip = (p) => (rand() < 0.5 ? p : [p[1], p[0]]);
  if (n <= 3) {
    const all = [];
    for (let i = 0; i < n; i += 1) for (let j = i + 1; j < n; j += 1) all.push([items[i], items[j]]);
    return shuffle(all, rand).map(flip);
  }
  let best = null;
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const edges = [];
    for (let c = 0; c < 2; c += 1) {
      const perm = shuffle(items, rand);
      for (let i = 0; i < n; i += 1) edges.push([perm[i], perm[(i + 1) % n]]);
    }
    const seen = new Set();
    let dup = 0;
    let same = 0;
    for (const [x, y] of edges) {
      const k = [x.id, y.id].sort().join('|');
      if (seen.has(k)) dup += 1;
      seen.add(k);
      if (x.cand === y.cand) same += 1;
    }
    const score = dup * 100 + same;
    if (!best || score < best.score) best = { score, edges };
    if (score === 0) break;
  }
  return shuffle(best.edges, rand).map(flip);
}


/**
 * Balanced schedule for a voice x temperature pool within one poem. items: [{id, voice, temp}].
 * Target: every take in about 3 comparisons (a 3-regular graph: a random Hamiltonian cycle plus a random
 * matching, about 1.5n comparisons). Each take must meet at least one opponent with a different voice AND one with
 * a different temperature; we prefer a same-voice opponent (isolates temperature) and a same-temperature
 * opponent (isolates voice). Fewest repeated pairs first, then fewest constraint misses. Sides are randomised.
 */
export function scheduleBalanced(items, seed) {
  const n = items.length;
  if (n < 2) return [];
  const rand = mulberry(seed);
  const flip = (p) => (rand() < 0.5 ? p : [p[1], p[0]]);
  if (n <= 3) {
    const all = [];
    for (let i = 0; i < n; i += 1) for (let j = i + 1; j < n; j += 1) all.push([items[i], items[j]]);
    return shuffle(all, rand).map(flip);
  }
  let best = null;
  for (let attempt = 0; attempt < 4000; attempt += 1) {
    const edges = [];
    const perm = shuffle(items, rand);
    for (let i = 0; i < n; i += 1) edges.push([perm[i], perm[(i + 1) % n]]);
    const p2 = shuffle(items, rand);
    for (let i = 0; i + 1 < n; i += 2) edges.push([p2[i], p2[i + 1]]);
    const seen = new Set();
    let dup = 0;
    const nb = new Map(items.map((it) => [it.id, []]));
    for (const [x, y] of edges) {
      const k = [x.id, y.id].sort().join('|');
      if (seen.has(k)) dup += 1;
      seen.add(k);
      nb.get(x.id).push(y);
      nb.get(y.id).push(x);
    }
    let miss = 0;
    let soft = 0;
    for (const it of items) {
      const o = nb.get(it.id);
      if (!o.some((y) => y.voice !== it.voice)) miss += 1;
      if (!o.some((y) => y.temp !== it.temp)) miss += 1;
      if (!o.some((y) => y.voice === it.voice && y.temp !== it.temp)) soft += 1;
      if (!o.some((y) => y.temp === it.temp && y.voice !== it.voice)) soft += 1;
      if (o.some((y) => y.voice === it.voice && y.temp === it.temp)) soft += 1; // a pure replicate is uninformative here
    }
    const score = dup * 1000 + miss * 100 + soft;
    if (!best || score < best.score) best = { score, edges };
    if (score === 0) break;
  }
  return shuffle(best.edges, rand).map(flip);
}

export const CHIPS = ['rushed', 'dragging', 'sing-song', 'flat', 'great line endings', 'natural breath', 'no breath', 'mispronounced', 'robotic', 'heavy/grave', 'warm', 'theatrical'];

export function pairwiseHtml(data) {
  const j = JSON.stringify(data).replace(/</g, '\\u003c');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Voice review ${data.track}-r${data.round}</title><style>
:root{--bg:#121212;--card:#1d1d1d;--line:#333;--fg:#eee;--dim:#9a9a9a;--acc:#e0b84c;--bad:#ff6b6b;--ok:#6fcf86}
*{box-sizing:border-box}body{margin:0 auto;background:var(--bg);color:var(--fg);font:16px/1.5 system-ui,sans-serif;padding:14px;max-width:760px}
h1{font-size:19px;margin:0 0 2px}.sub{color:var(--dim);font-size:13px}.prog{height:6px;background:#2a2a2a;border-radius:3px;margin:10px 0}.prog i{display:block;height:100%;background:var(--acc);border-radius:3px;width:0}
.poem-en{white-space:pre-line;font:14px/1.6 Georgia,serif;color:var(--muted,#aaa);background:var(--card);border-radius:8px;padding:8px 14px;margin:-4px 0 8px;max-height:22vh;overflow:auto}
.poem{direction:rtl;white-space:pre-line;font:20px/1.9 'Amiri','Noto Naskh Arabic',serif;background:var(--card);border-radius:8px;padding:10px 14px;margin:8px 0;max-height:30vh;overflow:auto}
.pair{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:10px 0}.clip{background:var(--card);border:2px solid var(--line);border-radius:12px;padding:10px}.clip.win{border-color:var(--ok)}.clip.lose{opacity:.8}
.clip h3{margin:0 0 6px;font-size:22px}.play{width:100%;min-height:64px;font-size:20px}audio{width:100%;margin-top:8px;height:36px}
button{font:inherit;background:#262626;color:var(--fg);border:1px solid var(--line);border-radius:10px;padding:10px 14px;min-height:48px;cursor:pointer;touch-action:manipulation}
.choices{display:grid;grid-template-columns:1fr 1fr;gap:10px}.choices button{min-height:60px;font-size:17px}.choices button.on{background:var(--acc);color:#111;border-color:var(--acc);font-weight:600}.choices button.on.badb{background:var(--bad);border-color:var(--bad)}
.chips{display:flex;flex-wrap:wrap;gap:6px;margin:6px 0}.chips button{min-height:40px;padding:6px 12px;border-radius:20px;font-size:14px}.chips button.on{background:#3b5bdb;border-color:#3b5bdb}
.ship{display:flex;gap:6px;align-items:center;margin-top:8px;font-size:13px;color:var(--dim)}.ship button{min-height:40px;padding:6px 14px;font-size:15px}.ship button.yes.on{background:var(--ok);color:#111;border-color:var(--ok)}.ship button.no.on{background:var(--bad);color:#111;border-color:var(--bad)}.ship .ask{color:var(--acc)}.mood{display:inline-block;background:#2b2b2b;border-radius:14px;padding:2px 10px;font-size:13px;color:var(--acc);margin-left:6px}
.lbl{font-size:13px;color:var(--dim);margin-top:10px}textarea.note{width:100%;background:#111;color:var(--fg);border:1px solid var(--line);border-radius:8px;padding:8px;font:inherit;margin-top:6px}
.nav{display:flex;gap:10px;margin:12px 0}.nav button{flex:1}.bar{position:sticky;bottom:0;background:var(--bg);padding:10px 0;border-top:1px solid var(--line);display:flex;gap:10px;align-items:center}
#copy{background:var(--acc);color:#111;border-color:var(--acc);font-weight:600}#msg{color:var(--ok);font-size:13px}.hint{color:var(--dim);font-size:12px}
</style></head><body>
<h1>Voice review, track ${data.track} round ${data.round}</h1><div class="sub" id="where"></div><div class="prog"><i id="pbar"></i></div>
<div id="poem" class="poem"></div><div id="poem-en" class="poem-en"></div>
<div class="pair"><div class="clip" id="ca"><h3>A</h3><button class="play" id="pa">Play A (1)</button><audio id="aa" controls preload="none"></audio><div class="ship" id="sa"></div></div>
<div class="clip" id="cb"><h3>B</h3><button class="play" id="pb">Play B (2)</button><audio id="ab" controls preload="none"></audio><div class="ship" id="sb"></div></div></div>
<div class="choices" id="choices"></div>
<div class="lbl">Why? Tap reasons for A and/or B</div>
<div class="lbl">A</div><div class="chips" id="chipsA"></div><div class="lbl">B</div><div class="chips" id="chipsB"></div>
<textarea class="note" id="note" rows="2" placeholder="Other reason or note" hidden></textarea>
<div class="nav"><button id="prev">Prev (.)</button><button id="next">Next (/)</button></div>
<div class="hint">Keys: 1 play A, 2 play B, left arrow A better, right arrow B better, S about the same, X both bad, . previous, / next.</div>
<div class="bar"><button id="copy">Copy results JSON</button><span id="msg"></span></div>
<script>
const D=${j};
const CHIPS=${JSON.stringify(CHIPS)};
const KEY='review-pw-'+D.track+'-'+D.round;
let st={};try{st=JSON.parse(localStorage.getItem(KEY)||'{}')}catch(e){}
const save=()=>{try{localStorage.setItem(KEY,JSON.stringify(st))}catch(e){}};
const $=id=>document.getElementById(id);
const items={},comps=[];
for(const g of D.groups){for(const it of g.items)items[it.id]=it;for(const p of g.pairs)comps.push({poemId:g.poemId,title:g.title,mood:g.mood||'',moodGroup:g.moodGroup||'',lines:g.lines,english:g.english||[],a:p[0],b:p[1],id:p[0]+'~'+p[1]})}
st.__ship=st.__ship||{};
let i=0;try{i=Math.min(comps.length-1,Math.max(0,+(localStorage.getItem(KEY+'-i')||0)))}catch(e){}
const S=c=>st[c.id]||(st[c.id]={choice:null,a:[],b:[],note:''});
const audA=$('aa'),audB=$('ab');
function play(w){const x=w==='a'?audA:audB,y=w==='a'?audB:audA;y.pause();if(x.paused)x.play().catch(()=>{});else x.pause()}
audA.addEventListener('play',()=>audB.pause());audB.addEventListener('play',()=>audA.pause());
$('pa').onclick=()=>play('a');$('pb').onclick=()=>play('b');
const CH=[['a','A better'],['b','B better'],['same','About the same'],['bad','Both bad']];
function chipRow(host,side,c){host.textContent='';const s=S(c);
  for(const name of [...CHIPS,'other...']){const k=name==='other...'?'other':name;const b=document.createElement('button');b.textContent=name;
    if(s[side].includes(k))b.className='on';
    b.onclick=()=>{const l=s[side],ix=l.indexOf(k);if(ix>=0)l.splice(ix,1);else l.push(k);save();render()};host.append(b)}}
const seen={};
function shipRow(host,id){host.textContent='';const cur=st.__ship[id];
  const q=document.createElement('span');q.className=cur==null?'ask':'';q.textContent=cur==null?'Ship it?':'Ship it? (answered earlier, tap to change)';host.append(q);
  for(const [v,t,k] of [[true,'Yes','yes'],[false,'No','no']]){const b=document.createElement('button');b.textContent=t;b.className=k+(cur===v?' on':'');
    b.onclick=()=>{if(st.__ship[id]===v)delete st.__ship[id];else st.__ship[id]=v;save();render()};host.append(b)}}
function pick(v){const c=comps[i],s=S(c);s.choice=s.choice===v?null:v;save();render()}
function render(){const c=comps[i],s=S(c);
  $('where').textContent='Poem '+c.poemId+(c.title?' - '+c.title:'')+(c.mood?'  |  mood: '+c.mood+(c.moodGroup?' ('+c.moodGroup+')':''):'')+'  |  comparison '+(i+1)+' of '+comps.length+'  |  answered '+comps.filter(x=>S(x).choice).length;
  $('pbar').style.width=(100*comps.filter(x=>S(x).choice).length/comps.length)+'%';
  $('poem').textContent=c.lines.join('\\n');$('poem-en').textContent=(c.english||[]).join('\\n');$('poem-en').style.display=(c.english||[]).length?'':'none';
  for(const [w,a] of [['a',audA],['b',audB]]){const src=items[c[w]].src;if(a.dataset.src!==src){a.pause();a.dataset.src=src;a.src=src}}
  $('ca').className='clip'+(s.choice==='a'?' win':s.choice==='b'?' lose':'');$('cb').className='clip'+(s.choice==='b'?' win':s.choice==='a'?' lose':'');
  const ch=$('choices');ch.textContent='';
  for(const [v,t] of CH){const b=document.createElement('button');b.textContent=t;b.className=(s.choice===v?'on':'')+(v==='bad'?' badb':'');b.onclick=()=>pick(v);ch.append(b)}
  shipRow($('sa'),c.a);shipRow($('sb'),c.b);
  chipRow($('chipsA'),'a',c);chipRow($('chipsB'),'b',c);
  const n=$('note');n.hidden=!(s.a.includes('other')||s.b.includes('other')||s.note);n.value=s.note;
  $('prev').disabled=i===0;$('next').disabled=i===comps.length-1;
  try{localStorage.setItem(KEY+'-i',i)}catch(e){}}
$('note').oninput=e=>{S(comps[i]).note=e.target.value;save()};
const go=d=>{const j=i+d;if(j>=0&&j<comps.length){audA.pause();audB.pause();i=j;render();scrollTo(0,0)}};
$('prev').onclick=()=>go(-1);$('next').onclick=()=>go(1);
document.addEventListener('keydown',e=>{if(e.target.tagName==='TEXTAREA'||e.metaKey||e.ctrlKey||e.altKey)return;const k=e.key;
  if(k==='1')play('a');else if(k==='2')play('b');else if(k==='ArrowLeft'){e.preventDefault();pick('a')}else if(k==='ArrowRight'){e.preventDefault();pick('b')}
  else if(k==='s'||k==='S')pick('same');else if(k==='x'||k==='X')pick('bad');else if(k==='/'){e.preventDefault();go(1)}else if(k==='.'){e.preventDefault();go(-1)}});
function results(){const out=comps.filter(c=>S(c).choice).map(c=>{const s=S(c);return{poemId:c.poemId,mood:c.mood,moodGroup:c.moodGroup,a:c.a,b:c.b,aCandidate:items[c.a].cand,bCandidate:items[c.b].cand,aVoice:items[c.a].voice,bVoice:items[c.b].voice,aTemp:items[c.a].temp,bTemp:items[c.b].temp,choice:s.choice,chips:{a:[...s.a],b:[...s.b]},note:s.note||''}});
  const ship={},takes={};for(const g of D.groups)for(const it of g.items){takes[it.id]={poemId:g.poemId,moodGroup:g.moodGroup||'',voice:it.voice,temp:it.temp};if(st.__ship[it.id]!=null)ship[it.id]=st.__ship[it.id]}
  return{round:D.round,track:D.track,mode:'pairwise',comparisons:out,ship,takes}}
window.__results=results;
$('copy').onclick=async()=>{const r=results(),txt=JSON.stringify(r,null,2),m=$('msg');const ok='Copied '+r.comparisons.length+' of '+comps.length+' comparisons';
  try{await navigator.clipboard.writeText(txt);m.textContent=ok}
  catch(e){const ta=document.createElement('textarea');ta.value=txt;document.body.append(ta);ta.select();try{document.execCommand('copy');m.textContent=ok}catch(_){m.textContent='Copy failed, see console';console.log(txt)}ta.remove()}};
render();
</script></body></html>`;
}
