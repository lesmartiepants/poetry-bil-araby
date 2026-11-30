// Pairwise review page v2 (same keyboard flow and layout as the round 6 ship page, for fixed A/B comparisons).
// One poem per screen. The Arabic and English text and the key legend stay sticky at the top. Each comparison is a row
// with clip A and clip B (model hidden, sides shuffled by the builder). Keys:
//   1 / 2   play or pause A / B (resumes where it was paused; the other clip stops)
//   3       play the optional reference clip for that voice (when one exists)
//   A or Left arrow = A better, B or Right arrow = B better, S = about the same, X = both bad.
//   After a pick the page moves to the next unanswered comparison and plays its A clip.
//   R = replay the last-played clip from the start, Space = play/pause it, Up/Down = previous/next comparison,
//   , and . = previous / next poem.
// When served by review-server.mjs the page auto-saves to POST /save/<saveId> (e.g. B-r1); localStorage is the fallback,
// and an earlier server-side save is restored when this browser has no answers yet.
// Results JSON (superset of the old pairwise shape):
//   {round, track, mode:'pairwise', comparisons:[{poemId, voice, a, b, aCandidate, bCandidate, aModel, bModel, choice, chips, note}],
//    ship:{}, takes:{takeId:{poemId, voice, candidate, model, take}}}
import { CHIPS } from './pairwise.mjs';

export function pairwiseHtmlV2(data) {
  const j = JSON.stringify(data).replace(/</g, '\\u003c');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Voice compare ${data.track}-r${data.round}</title><style>
:root{--bg:#121212;--card:#1d1d1d;--line:#333;--fg:#eee;--dim:#9a9a9a;--acc:#e0b84c;--bad:#ff6b6b;--ok:#6fcf86}
*{box-sizing:border-box}body{margin:0 auto;background:var(--bg);color:var(--fg);font:16px/1.5 system-ui,sans-serif;padding:10px;max-width:820px}
h1{font-size:16px;margin:0}.top{background:var(--bg);padding:6px 0;border-bottom:1px solid var(--line)}
.row{display:flex;align-items:center;gap:10px;justify-content:space-between}
#counter{font-size:18px;font-weight:700;color:var(--acc)}#saved{font-size:12px;color:var(--ok)}#where{color:var(--dim);font-size:12px}
.prog{height:6px;background:#2a2a2a;border-radius:3px;margin:4px 0}.prog i{display:block;height:100%;background:var(--ok);border-radius:3px;width:0}
#big{font-size:44px;font-weight:800;line-height:1;color:var(--acc);min-width:90px;text-align:right}
.legend{font-size:12px;color:var(--dim);margin:0;grid-column:1/-1}@media(hover:none){.legend{display:none}}.legend kbd{background:#2a2a2a;border:1px solid #444;border-radius:4px;padding:0 5px;color:var(--fg)}
.poem{direction:rtl;white-space:pre-line;font:21px/1.9 'Amiri','Noto Naskh Arabic',serif;background:var(--card);border-radius:8px;padding:8px 14px;margin:0;max-height:22vh;overflow:auto}
.en{white-space:pre-line;font:14px/1.5 Georgia,serif;color:#aaa;background:var(--card);border-radius:8px;padding:6px 14px;margin:0;max-height:15vh;overflow:auto}
.text{position:sticky;top:0;z-index:6;background:var(--bg);padding:6px 0;display:grid;gap:6px;border-bottom:1px solid var(--line)}
@media(min-width:760px){.text{grid-template-columns:1fr 1fr;align-items:start}.text .poem,.text .en{max-height:34vh}}
.cmp{background:var(--card);border:3px solid var(--line);border-radius:14px;padding:10px;margin:10px 0;scroll-margin-top:42vh;scroll-margin-bottom:80px}
.cmp.done{border-color:var(--ok)}.cmp.bad{border-color:var(--bad)}.cmp.cur{outline:4px solid var(--acc);outline-offset:2px;background:#232018}
.chead{display:flex;justify-content:space-between;color:var(--dim);font-size:13px;margin-bottom:6px}.chead b{color:var(--acc);font-size:15px}
.pair{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.clip{border:2px solid var(--line);border-radius:12px;padding:8px}.clip.win{border-color:var(--ok)}.clip.lose{opacity:.7}.clip.playing{border-color:var(--acc)}
.head{display:flex;gap:8px;align-items:center}
.num{min-width:56px;min-height:56px;font-size:26px;font-weight:800;border-radius:12px}.clip.playing .num{background:var(--acc);color:#111;border-color:var(--acc)}
audio{flex:1;min-width:0;height:40px;width:100%}
button{font:inherit;background:#262626;color:var(--fg);border:1px solid var(--line);border-radius:12px;padding:8px 12px;min-height:44px;cursor:pointer;touch-action:manipulation}
.choices{display:grid;grid-template-columns:1fr 1fr 1fr 1fr;gap:8px;margin:8px 0 4px}.choices button{min-height:58px;font-size:17px;font-weight:700;border-width:2px}
.choices button.on{background:var(--ok);color:#0b0b0b;border-color:var(--ok)}.choices button.on.badb{background:var(--bad);border-color:var(--bad)}
.ref{margin-top:8px;display:flex;gap:8px;align-items:center;font-size:13px;color:var(--dim)}.ref audio{height:34px}
details{margin-top:4px}summary{color:var(--dim);font-size:13px;cursor:pointer}
.lbl{font-size:12px;color:var(--dim);margin-top:6px}
.chips{display:flex;flex-wrap:wrap;gap:6px;margin:4px 0}.chips button{min-height:34px;padding:3px 10px;border-radius:18px;font-size:13px}.chips button.on{background:#3b5bdb;border-color:#3b5bdb}
textarea.note{width:100%;background:#111;color:var(--fg);border:1px solid var(--line);border-radius:8px;padding:8px;font:inherit}
.nav{display:flex;gap:10px;margin:10px 0}.nav button{flex:1}.bar{background:var(--bg);padding:8px 0;border-top:1px solid var(--line);display:flex;gap:10px;align-items:center}
#copy{background:var(--acc);color:#111;border-color:var(--acc);font-weight:700}#msg{color:var(--ok);font-size:13px}
</style></head><body>
<div class="top"><div class="row"><div><h1>Voice compare, round ${data.round} (blind: which sounds better?)</h1><div id="counter"></div></div><div style="text-align:right"><div id="big"></div><div id="saved"></div></div></div>
<div class="prog"><i id="pbar"></i></div><div id="where"></div></div>
<div class="text"><div class="legend"><kbd>1</kbd><kbd>2</kbd> play A / B <kbd>3</kbd> reference <kbd>A</kbd>/<kbd>&larr;</kbd> A better <kbd>B</kbd>/<kbd>&rarr;</kbd> B better <kbd>S</kbd> same <kbd>X</kbd> both bad <kbd>R</kbd> replay <kbd>Space</kbd> play/pause <kbd>&uarr;</kbd><kbd>&darr;</kbd> comparison <kbd>,</kbd><kbd>.</kbd> poem</div><div class="poem" id="poem"></div><div class="en" id="en"></div></div>
<div id="cmps"></div>
<div class="nav"><button id="prev">&lt; Prev poem (,)</button><button id="next">Next poem (.) &gt;</button></div>
<div class="bar"><button id="copy">Copy results JSON</button><span id="msg"></span></div>
<script>
const D=${j};
const CHIPS=${JSON.stringify(CHIPS)};
const KEY='review-pw2-'+D.track+'-'+D.round;
let st={};try{st=JSON.parse(localStorage.getItem(KEY)||'{}')}catch(e){}
const TOK=new URLSearchParams(location.search).get('t');
const $=id=>document.getElementById(id);
const all=D.groups.flatMap(g=>g.comps);
const S=c=>st[c.id]||(st[c.id]={choice:null,a:[],b:[],note:''});
const answered=()=>all.filter(c=>S(c).choice).length;
let gi=0;try{gi=Math.min(D.groups.length-1,Math.max(0,+(localStorage.getItem(KEY+'-i')||0)))}catch(e){}
let cur=0,last=null;const cards=[];
const items=D.items;
const url=s=>s+(TOK?'?t='+encodeURIComponent(TOK):'');
function results(){const comparisons=all.filter(c=>S(c).choice).map(c=>{const s=S(c),a=items[c.a],b=items[c.b];
    return{poemId:c.poemId,voice:c.voice,a:c.a,b:c.b,aCandidate:a.cand,bCandidate:b.cand,aModel:a.model,bModel:b.model,choice:s.choice,chips:{a:[...s.a],b:[...s.b]},note:s.note||''}});
  const takes={};for(const k in items){const t=items[k];if(t.cand!=='ref')takes[k]={poemId:t.poemId,voice:t.voice,candidate:t.cand,model:t.model,take:t.take}}
  return{round:D.round,track:D.track,mode:'pairwise',comparisons,ship:{},takes}}
window.__results=results;
let saveTimer=null;
function persist(){try{localStorage.setItem(KEY,JSON.stringify(st))}catch(e){}
  if(location.protocol==='file:')return;clearTimeout(saveTimer);
  saveTimer=setTimeout(async()=>{const sv=$('saved');try{const r=await fetch('/save/'+(D.saveId||D.round)+(TOK?'?t='+encodeURIComponent(TOK):''),{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(results())});
    sv.textContent=r.ok?'saved \\u2713 '+new Date().toLocaleTimeString():'NOT saved to server ('+r.status+'), kept in this browser'}catch(e){sv.textContent='NOT saved to server, kept in this browser'}},400)}
function head(){const g=D.groups[gi];
  $('counter').textContent='answered '+answered()+'/'+all.length;
  $('pbar').style.width=(100*answered()/Math.max(1,all.length))+'%';
  $('where').textContent='Poem '+(gi+1)+' of '+D.groups.length+' | '+g.poemId+(g.title?' - '+g.title:'')+(g.poet?' ('+g.poet+')':'')+' | here '+g.comps.filter(c=>S(c).choice).length+'/'+g.comps.length;
  $('big').textContent=g.comps.length?(cur+1)+'/'+g.comps.length:''}
function paint(){head();const g=D.groups[gi];
  cards.forEach((r,ix)=>{const c=g.comps[ix],s=S(c);
    r.el.className='cmp'+(s.choice==='bad'?' bad':s.choice?' done':'')+(ix===cur?' cur':'');
    r.ca.className='clip'+(s.choice==='a'?' win':s.choice==='b'?' lose':'')+(last&&last.ix===ix&&last.which==='a'&&!r.aa.paused?' playing':'');
    r.cb.className='clip'+(s.choice==='b'?' win':s.choice==='a'?' lose':'')+(last&&last.ix===ix&&last.which==='b'&&!r.ab.paused?' playing':'');
    r.btns.forEach(([b,v])=>{b.className=(s.choice===v?'on':'')+(v==='bad'?' badb':'')});
    for(const side of ['a','b']){const cc=s[side];r.chips[side].forEach(b=>{b.className=cc.includes(b.dataset.k)?'on':''})}})}
function pauseAll(except){cards.forEach(r=>{for(const a of [r.aa,r.ab,r.ar])if(a&&a!==except)a.pause()})}
function audioOf(ix,which){const r=cards[ix];return which==='a'?r.aa:which==='b'?r.ab:r.ar}
function play(ix,which,{restart=false,scroll=false,toggle=true}={}){const a=audioOf(ix,which);if(!a)return;cur=ix;
  if(toggle&&!a.paused){a.pause();paint();return}
  pauseAll(a);if(restart)a.currentTime=0;last={ix,which};a._prog=true;const p=a.play();if(p&&p.catch)p.catch(()=>{a._prog=false});paint();
  if(scroll)cards[ix].el.scrollIntoView({block:'nearest'})}
function render(){const g=D.groups[gi];
  $('poem').textContent=g.lines.join('\\n');$('en').textContent=(g.english||[]).join('\\n');$('en').hidden=!(g.english||[]).length;
  const host=$('cmps');host.textContent='';cards.length=0;
  g.comps.forEach((c,ix)=>{const el=document.createElement('div');
    const ch=document.createElement('div');ch.className='chead';const l1=document.createElement('span'),l2=document.createElement('span'),bb=document.createElement('b');bb.textContent='Comparison '+(ix+1);l1.append(bb,document.createTextNode(' of '+g.comps.length));l2.textContent='Voice: '+c.voice;ch.append(l1,l2);el.append(ch);
    const pair=document.createElement('div');pair.className='pair';
    const mk=(which,id)=>{const box=document.createElement('div');const h=document.createElement('div');h.className='head';
      const num=document.createElement('button');num.className='num';num.textContent=which.toUpperCase();num.onclick=()=>play(ix,which);
      const a=document.createElement('audio');a.controls=true;a.preload='none';a.src=url(items[id].src);
      a.addEventListener('play',()=>{if(a._prog){a._prog=false;return}pauseAll(a);cur=ix;last={ix,which};paint()});a.addEventListener('pause',paint);a.addEventListener('ended',paint);
      h.append(num,a);box.append(h);return{box,a}};
    const A=mk('a',c.a),B=mk('b',c.b);A.box.className='clip';B.box.className='clip';pair.append(A.box,B.box);el.append(pair);
    const cho=document.createElement('div');cho.className='choices';const btns=[];
    for(const [v,t] of [['a','A better (A)'],['b','B better (B)'],['same','Same (S)'],['bad','Both bad (X)']]){const b=document.createElement('button');b.textContent=t;b.onclick=()=>answer(v,ix);cho.append(b);btns.push([b,v])}
    el.append(cho);
    let ar=null;if(c.ref){const rf=document.createElement('div');rf.className='ref';rf.append(document.createTextNode('Reference (3): stored production recording, '+c.ref.label+' '));
      ar=document.createElement('audio');ar.controls=true;ar.preload='none';ar.src=url(c.ref.src);ar.addEventListener('play',()=>{if(ar._prog){ar._prog=false;return}pauseAll(ar);cur=ix;last={ix,which:'r'};paint()});rf.append(ar);el.append(rf)}
    const det=document.createElement('details');const sm=document.createElement('summary');sm.textContent='Reasons / note (optional)';det.append(sm);
    const s=S(c);const chips={a:[],b:[]};
    for(const side of ['a','b']){const l=document.createElement('div');l.className='lbl';l.textContent='Clip '+side.toUpperCase();det.append(l);const row=document.createElement('div');row.className='chips';
      for(const name of CHIPS){const b=document.createElement('button');b.textContent=name;b.dataset.k=name;b.onclick=()=>{const arr=s[side],k=arr.indexOf(name);if(k>=0)arr.splice(k,1);else arr.push(name);persist();paint()};row.append(b);chips[side].push(b)}
      det.append(row)}
    const n=document.createElement('textarea');n.className='note';n.rows=1;n.placeholder='Note (optional)';n.value=s.note||'';n.oninput=()=>{s.note=n.value;persist()};det.append(n);el.append(det);
    cards.push({el,ca:A.box,cb:B.box,aa:A.a,ab:B.a,ar,btns,chips});host.append(el)});
  const first=g.comps.findIndex(c=>!S(c).choice);cur=first>=0?first:0;paint();
  $('prev').disabled=gi===0;$('next').disabled=gi===D.groups.length-1;
  try{localStorage.setItem(KEY+'-i',gi)}catch(e){}}
function go(d){const k=gi+d;if(k<0||k>=D.groups.length)return;pauseAll();gi=k;render();scrollTo(0,0)}
function nextTarget(from){const g=D.groups[gi];
  for(let k=1;k<=g.comps.length;k++){const ix=(from+k)%g.comps.length;if(!S(g.comps[ix]).choice)return{poem:gi,ix}}
  for(let k=1;k<=D.groups.length;k++){const p=(gi+k)%D.groups.length;const ix=D.groups[p].comps.findIndex(c=>!S(c).choice);if(ix>=0)return{poem:p,ix}}
  return null}
function answer(v,ix){const g=D.groups[gi],c=g.comps[ix===undefined?cur:ix];ix=g.comps.indexOf(c);const s=S(c);s.choice=s.choice===v?null:v;persist();cur=ix;paint();
  if(!s.choice)return;
  const nt=nextTarget(ix);if(!nt){pauseAll();return}
  if(nt.poem!==gi){pauseAll();gi=nt.poem;render();scrollTo(0,0);play(nt.ix,'a',{toggle:false})}
  else{cur=nt.ix;play(nt.ix,'a',{toggle:false,scroll:true})}}
$('prev').onclick=()=>go(-1);$('next').onclick=()=>go(1);
document.addEventListener('keydown',e=>{if(e.target.tagName==='TEXTAREA'||e.target.tagName==='INPUT'||e.metaKey||e.ctrlKey||e.altKey)return;const k=e.key;
  if(e.repeat&&k!=='ArrowUp'&&k!=='ArrowDown')return;
  if(k==='1'){e.preventDefault();play(cur,'a',{scroll:true})}
  else if(k==='2'){e.preventDefault();play(cur,'b',{scroll:true})}
  else if(k==='3'){e.preventDefault();play(cur,'r',{scroll:true})}
  else if(k==='a'||k==='A'||k==='ArrowLeft'){e.preventDefault();answer('a',cur)}
  else if(k==='b'||k==='B'||k==='ArrowRight'){e.preventDefault();answer('b',cur)}
  else if(k==='s'||k==='S'){e.preventDefault();answer('same',cur)}
  else if(k==='x'||k==='X'){e.preventDefault();answer('bad',cur)}
  else if(k==='r'||k==='R'){e.preventDefault();const l=last||{ix:cur,which:'a'};play(l.ix,l.which,{restart:true,toggle:false,scroll:true})}
  else if(k===' '){e.preventDefault();const l=last||{ix:cur,which:'a'};play(l.ix,l.which,{scroll:true})}
  else if(k==='ArrowDown'){e.preventDefault();const g=D.groups[gi];if(cur<g.comps.length-1){pauseAll();cur=cur+1;paint();cards[cur].el.scrollIntoView({block:'nearest'})}}
  else if(k==='ArrowUp'){e.preventDefault();if(cur>0){pauseAll();cur=cur-1;paint();cards[cur].el.scrollIntoView({block:'nearest'})}}
  else if(k===','){e.preventDefault();go(-1)}
  else if(k==='.'){e.preventDefault();go(1)}});
$('copy').onclick=async()=>{const r=results(),txt=JSON.stringify(r,null,2),m=$('msg');const ok='Copied '+r.comparisons.length+' of '+all.length+' comparisons';
  try{await navigator.clipboard.writeText(txt);m.textContent=ok}
  catch(e){const ta=document.createElement('textarea');ta.value=txt;document.body.append(ta);ta.select();try{document.execCommand('copy');m.textContent=ok}catch(_){m.textContent='Copy failed, see console';console.log(txt)}ta.remove()}};
// restore an earlier server-side save when this browser has no answers yet
(async()=>{if(location.protocol==='file:'||answered())return;
  try{const r=await fetch(url('results-user.json'));if(!r.ok)return;const j=await r.json();
    if(j&&j.comparisons&&j.comparisons.length){for(const x of j.comparisons){const c=all.find(q=>q.a===x.a&&q.b===x.b);if(!c)continue;const s=S(c);s.choice=x.choice;s.a=x.chips?.a||[];s.b=x.chips?.b||[];s.note=x.note||''}render()}}catch(e){}})();
render();
</script></body></html>`;
}
