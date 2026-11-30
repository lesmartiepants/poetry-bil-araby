// Ship-mode review page v2: one poem per screen. Takes of the same arm sit next to each other (blind: no labels,
// arm order shuffled per poem by the builder), a subtle divider between arms. Keyboard flow for speed:
//   M = YES (ship), N = NO, then auto-advance to the next unanswered clip and auto-play it;
//   B = star as best, R = replay from the start, 1-9 = jump to clip N and RESUME where it was paused,
//   Space = play/pause, Left/Right = previous/next poem.
// Settled arms (>=6 answered and clearly good or clearly bad) are skipped by the auto-advance (toggle, default on unless data.skipDefault is false).
// When served by review-server.mjs the page auto-saves to POST /save/<round>; localStorage is the fallback.
// Results JSON:
//   {round, mode:'ship', ship:{takeId:bool}, best:{poemId:takeId}, chips, notes, takes:{takeId:{arm,voice,temp,model,via,poemId,take}},
//    settled:{arm:{atAnswered,yes,n}}}
import { CHIPS } from './pairwise.mjs';

export function shipHtml(data) {
  const j = JSON.stringify(data).replace(/</g, '\\u003c');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Voice ship review ${data.track}-r${data.round}</title><style>
:root{--bg:#121212;--card:#1d1d1d;--line:#333;--fg:#eee;--dim:#9a9a9a;--acc:#e0b84c;--bad:#ff6b6b;--ok:#6fcf86}
*{box-sizing:border-box}body{margin:0 auto;background:var(--bg);color:var(--fg);font:16px/1.5 system-ui,sans-serif;padding:10px;max-width:780px}
h1{font-size:16px;margin:0}.top{background:var(--bg);padding:6px 0;border-bottom:1px solid var(--line)}
.row{display:flex;align-items:center;gap:10px;justify-content:space-between}
#counter{font-size:18px;font-weight:700;color:var(--acc)}#saved{font-size:12px;color:var(--ok)}#where{color:var(--dim);font-size:12px}
.prog{height:6px;background:#2a2a2a;border-radius:3px;margin:4px 0}.prog i{display:block;height:100%;background:var(--ok);border-radius:3px;width:0}
#big{font-size:44px;font-weight:800;line-height:1;color:var(--acc);min-width:90px;text-align:right}
.skip{font-size:13px;color:var(--dim);margin:4px 0}.skip label{cursor:pointer}
.legend{font-size:12px;color:var(--dim);margin:0;grid-column:1/-1}@media(hover:none){.legend{display:none}}.legend kbd{background:#2a2a2a;border:1px solid #444;border-radius:4px;padding:0 5px;color:var(--fg)}
.feel{display:inline-block;background:#2b2b2b;border-radius:14px;padding:2px 12px;color:var(--acc);font-size:14px;margin:4px 0}
.poem{direction:rtl;white-space:pre-line;font:21px/1.9 'Amiri','Noto Naskh Arabic',serif;background:var(--card);border-radius:8px;padding:8px 14px;margin:0;max-height:22vh;overflow:auto}
.en{white-space:pre-line;font:14px/1.5 Georgia,serif;color:#aaa;background:var(--card);border-radius:8px;padding:6px 14px;margin:0;max-height:15vh;overflow:auto}
.text{position:sticky;top:0;z-index:6;background:var(--bg);padding:6px 0;display:grid;gap:6px;border-bottom:1px solid var(--line)}
.clip{scroll-margin-top:42vh}
@media(min-width:760px){.text{grid-template-columns:1fr 1fr;align-items:start}.text .poem,.text .en{max-height:34vh}}
.clip{background:var(--card);border:3px solid var(--line);border-radius:14px;padding:10px;margin:8px 0;scroll-margin-top:150px;scroll-margin-bottom:80px}
.clip.pairstart{margin-top:22px;box-shadow:0 -14px 0 -11px #3a3a3a}
.clip.yes{border-color:var(--ok)}.clip.no{border-color:var(--bad)}.clip.unans{border-color:#555}
.clip.cur{outline:4px solid var(--acc);outline-offset:2px;background:#232018}.clip.skipped{opacity:.55}
.head{display:flex;gap:10px;align-items:center}
.num{min-width:64px;min-height:64px;font-size:30px;font-weight:800;border-radius:12px}.clip.cur .num{background:var(--acc);color:#111;border-color:var(--acc)}
audio{flex:1;min-width:0;height:40px}
button{font:inherit;background:#262626;color:var(--fg);border:1px solid var(--line);border-radius:12px;padding:8px 12px;min-height:44px;cursor:pointer;touch-action:manipulation}
.ship{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:8px 0 4px}.ship button{min-height:72px;font-size:24px;font-weight:700;border-width:2px}
.ship .y.on{background:var(--ok);color:#0b0b0b;border-color:var(--ok)}.ship .n.on{background:var(--bad);color:#0b0b0b;border-color:var(--bad)}
.star{min-height:36px;padding:2px 10px;font-size:13px}.star.on{background:var(--acc);color:#111;border-color:var(--acc)}
details{margin-top:4px}summary{color:var(--dim);font-size:13px;cursor:pointer}
.chips{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0}.chips button{min-height:34px;padding:3px 10px;border-radius:18px;font-size:13px}.chips button.on{background:#3b5bdb;border-color:#3b5bdb}
textarea.note{width:100%;background:#111;color:var(--fg);border:1px solid var(--line);border-radius:8px;padding:8px;font:inherit}
.nav{display:flex;gap:10px;margin:10px 0}.nav button{flex:1}.bar{background:var(--bg);padding:8px 0;border-top:1px solid var(--line);display:flex;gap:10px;align-items:center}
#copy{background:var(--acc);color:#111;border-color:var(--acc);font-weight:700}#msg{color:var(--ok);font-size:13px}
</style></head><body>
<div class="top"><div class="row"><div><h1>Voice ship review, round ${data.round}</h1><div id="counter"></div></div><div style="text-align:right"><div id="big"></div><div id="saved"></div></div></div>
<div class="prog"><i id="pbar"></i></div><div id="where"></div>
<div class="skip"><label><input type="checkbox" id="skiptoggle" checked> Skip settled options</label> <span id="skipnote"></span></div></div>
<div><span class="feel" id="feel"></span></div>
<div class="text"><div class="legend"><kbd>M</kbd> yes <kbd>N</kbd> no <kbd>B</kbd> best <kbd>R</kbd> replay <kbd>1</kbd>-<kbd>9</kbd> jump to clip (resumes) <kbd>Space</kbd> play/pause <kbd>&larr;</kbd><kbd>&rarr;</kbd> poem</div><div class="poem" id="poem"></div><div class="en" id="en"></div></div>
<div id="clips"></div>
<div class="nav"><button id="prev">&larr; Prev poem</button><button id="next">Next poem &rarr;</button></div>
<div class="bar"><button id="copy">Copy results JSON</button><span id="msg"></span></div>
<script>
const D=${j};
const CHIPS=${JSON.stringify(CHIPS)};
const KEY='review-ship-'+D.track+'-'+D.round;
let st={};try{st=JSON.parse(localStorage.getItem(KEY)||'{}')}catch(e){}
st.ship=st.ship||{};st.best=st.best||{};st.chips=st.chips||{};st.notes=st.notes||{};st.settled=st.settled||{};if(st.skip===undefined)st.skip=D.skipDefault!==false;
const TOK=new URLSearchParams(location.search).get('t');
const $=id=>document.getElementById(id);
const all=D.groups.flatMap(g=>g.takes);
const answered=()=>all.filter(t=>st.ship[t.id]!=null).length;
let gi=0;try{gi=Math.min(D.groups.length-1,Math.max(0,+(localStorage.getItem(KEY+'-i')||0)))}catch(e){}
let cur=0;const cards=[];
function results(){const takes={},chips={},notes={};
  for(const g of D.groups)for(const t of g.takes){takes[t.id]={arm:t.arm,voice:t.voice,temp:t.temp,model:t.model,via:t.via,poemId:g.poemId,take:t.take,...(t.suspect?{gateSuspect:true}:{})};
    if((st.chips[t.id]||[]).length)chips[t.id]=[...st.chips[t.id]];if(st.notes[t.id])notes[t.id]=st.notes[t.id]}
  return{round:D.round,mode:'ship',ship:{...st.ship},best:{...st.best},chips,notes,takes,settled:JSON.parse(JSON.stringify(st.settled))}}
window.__results=results;
let saveTimer=null;
function persist(){try{localStorage.setItem(KEY,JSON.stringify(st))}catch(e){}
  if(location.protocol==='file:')return;clearTimeout(saveTimer);
  saveTimer=setTimeout(async()=>{const sv=$('saved');try{const r=await fetch('/save/'+D.round+(TOK?'?t='+encodeURIComponent(TOK):''),{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(results())});
    sv.textContent=r.ok?'saved \\u2713 '+new Date().toLocaleTimeString():'not saved to server ('+r.status+'), kept in this browser'}catch(e){sv.textContent='not saved to server, kept in this browser'}},400)}
const wil=(y,n)=>{const z=1.645,p=y/n,d=1+z*z/n,c=(p+z*z/(2*n))/d,h=z*Math.sqrt(p*(1-p)/n+z*z/(4*n*n))/d;return[c-h,c+h]};
function armStats(){const m={};for(const t of all){const s=m[t.arm]||(m[t.arm]={n:0,yes:0});if(st.ship[t.id]!=null){s.n++;if(st.ship[t.id])s.yes++}}return m}
function updateSettled(){const m=armStats(),tot=answered();
  for(const a in m){if(st.settled[a])continue;const s=m[a];if(s.n<6)continue;const r=s.yes/s.n,w=wil(s.yes,s.n);
    if(r>=5/6||r<=1/6||w[0]>=0.8||w[1]<=0.3)st.settled[a]={atAnswered:tot,yes:s.yes,n:s.n}}}
const skipped=t=>st.skip&&st.settled[t.arm]&&st.ship[t.id]==null;
const eligible=t=>st.ship[t.id]==null&&!skipped(t);
function head(){const g=D.groups[gi];
  $('counter').textContent='ship answered '+answered()+'/'+all.length;
  $('pbar').style.width=(100*answered()/Math.max(1,all.length))+'%';
  $('where').textContent='Poem '+(gi+1)+' of '+D.groups.length+' | '+g.poemId+(g.title?' - '+g.title:'')+(g.poet?' ('+g.poet+')':'')+' | here '+g.takes.filter(t=>st.ship[t.id]!=null).length+'/'+g.takes.length;
  const sk=all.filter(skipped).length;$('skipnote').textContent=sk?'skipping '+sk+' clips from settled options':(Object.keys(st.settled).length?'(no clips left to skip)':'');
  $('skiptoggle').checked=!!st.skip}
function paint(){head();const g=D.groups[gi];
  cards.forEach((r,ix)=>{const v=st.ship[r.id];
    r.c.className='clip '+(v===true?'yes':v===false?'no':'unans')+(r.pairstart?' pairstart':'')+(ix===cur?' cur':'')+(skipped(g.takes[ix])?' skipped':'');
    r.yes.className='y'+(v===true?' on':'');r.no.className='n'+(v===false?' on':'');
    const best=st.best[g.poemId]===r.id;r.sb.className='star'+(best?' on':'');r.sb.textContent=best?'Best for this poem':'Best? (B)';
    const cc=st.chips[r.id]||[];r.chips.forEach(b=>{b.className=cc.includes(b.textContent)?'on':''})});
  $('big').textContent=cards.length?String(cur+1):''}
function pauseAll(except){cards.forEach(r=>{if(r.a!==except)r.a.pause()})}
function setCur(ix,{play=false,restart=false,scroll=false}={}){if(ix<0||ix>=cards.length)return;cur=ix;const r=cards[ix];pauseAll(r.a);
  if(restart)r.a.currentTime=0;paint();
  if(play){r.a._prog=true;const p=r.a.play();if(p&&p.catch)p.catch(()=>{r.a._prog=false})}
  if(scroll)r.c.scrollIntoView({block:'nearest'})}
function render(){const g=D.groups[gi];
  $('feel').textContent='Feeling: '+(g.feeling||'');
  $('poem').textContent=g.lines.join('\\n');$('en').textContent=(g.english||[]).join('\\n');$('en').hidden=!(g.english||[]).length;
  const host=$('clips');host.textContent='';cards.length=0;
  g.takes.forEach((t,ix)=>{const c=document.createElement('div');
    const hd=document.createElement('div');hd.className='head';
    const num=document.createElement('button');num.className='num';num.textContent=String(ix+1);
    num.onclick=()=>{const a=cards[ix].a;if(cur===ix&&!a.paused)a.pause();else setCur(ix,{play:true})};
    const a=document.createElement('audio');a.controls=true;a.preload='none';a.src=t.src+(TOK?'?t='+encodeURIComponent(TOK):'');a.addEventListener('play',()=>{if(a._prog){a._prog=false;return}pauseAll(a);if(cur!==ix){cur=ix;paint()}}); // programmatic plays already paused the others; this is for the native controls
    const sb=document.createElement('button');sb.className='star';sb.onclick=()=>{if(st.best[g.poemId]===t.id)delete st.best[g.poemId];else st.best[g.poemId]=t.id;persist();paint()};
    hd.append(num,a,sb);c.append(hd);
    const sh=document.createElement('div');sh.className='ship';const btn={};
    for(const [val,txt,cl] of [[true,'YES (M)','y'],[false,'NO (N)','n']]){const b=document.createElement('button');b.textContent=txt;b.onclick=()=>answer(val,ix);sh.append(b);btn[cl]=b}
    c.append(sh);
    const det=document.createElement('details');const sm=document.createElement('summary');sm.textContent='Reason / note (optional)';det.append(sm);
    const ch=document.createElement('div');ch.className='chips';const cc=st.chips[t.id]||(st.chips[t.id]=[]);const chipBtns=[];
    for(const name of CHIPS){const b=document.createElement('button');b.textContent=name;b.onclick=()=>{const k=cc.indexOf(name);if(k>=0)cc.splice(k,1);else cc.push(name);persist();paint()};ch.append(b);chipBtns.push(b)}
    det.append(ch);
    const n=document.createElement('textarea');n.className='note';n.rows=1;n.placeholder='Note (optional)';n.value=st.notes[t.id]||'';n.oninput=()=>{st.notes[t.id]=n.value;persist()};det.append(n);c.append(det);
    cards.push({id:t.id,c,a,sb,yes:btn.y,no:btn.n,chips:chipBtns,pairstart:ix>0&&g.takes[ix-1].arm!==t.arm});host.append(c)});
  const first=g.takes.findIndex(eligible);cur=first>=0?first:0;paint();
  $('prev').disabled=gi===0;$('next').disabled=gi===D.groups.length-1;
  try{localStorage.setItem(KEY+'-i',gi)}catch(e){}}
function go(d,{play=false}={}){const j=gi+d;if(j<0||j>=D.groups.length)return false;pauseAll();gi=j;render();scrollTo(0,0);if(play&&cards.length)setCur(cur,{play:true});return true}
function nextTarget(from){const g=D.groups[gi];
  for(let k=1;k<=g.takes.length;k++){const ix=(from+k)%g.takes.length;if(eligible(g.takes[ix]))return{poem:gi,ix}}
  for(let k=1;k<=D.groups.length;k++){const p=(gi+k)%D.groups.length;const ix=D.groups[p].takes.findIndex(eligible);if(ix>=0)return{poem:p,ix}}
  return null}
function answer(val,ix,viaKey){const g=D.groups[gi];const t=g.takes[ix===undefined?cur:ix];ix=g.takes.indexOf(t);st.ship[t.id]=val;updateSettled();persist();cur=ix;paint();
  const nt=nextTarget(ix);
  if(!nt){pauseAll();return}
  if(nt.poem!==gi){pauseAll();gi=nt.poem;render();scrollTo(0,0);setCur(nt.ix,{play:true})}
  else setCur(nt.ix,{play:true,scroll:!!viaKey})}
$('prev').onclick=()=>go(-1);$('next').onclick=()=>go(1);
$('skiptoggle').onchange=e=>{st.skip=e.target.checked;persist();paint()};
document.addEventListener('keydown',e=>{if(e.target.tagName==='TEXTAREA'||e.target.tagName==='INPUT'||e.metaKey||e.ctrlKey||e.altKey)return;const k=e.key;
  if(e.repeat&&k!=='ArrowLeft'&&k!=='ArrowRight')return;
  if(k==='m'||k==='M'){e.preventDefault();answer(true,cur,true)}
  else if(k==='n'||k==='N'){e.preventDefault();answer(false,cur,true)}
  else if(k==='b'||k==='B'){const g=D.groups[gi],t=g.takes[cur];if(st.best[g.poemId]===t.id)delete st.best[g.poemId];else st.best[g.poemId]=t.id;persist();paint()}
  else if(k==='r'||k==='R'){e.preventDefault();setCur(cur,{play:true,restart:true,scroll:true})}
  else if(k>='1'&&k<='9'){const ix=+k-1;if(ix<cards.length){e.preventDefault();setCur(ix,{play:true,scroll:true})}}
  else if(k===' '){e.preventDefault();const a=cards[cur]&&cards[cur].a;if(a){if(a.paused){a._prog=true;const p=a.play();if(p&&p.catch)p.catch(()=>{a._prog=false})}else a.pause()}}
  else if(k==='ArrowLeft'){e.preventDefault();go(-1)}
  else if(k==='ArrowRight'){e.preventDefault();go(1)}});
$('copy').onclick=async()=>{const r=results(),txt=JSON.stringify(r,null,2),m=$('msg');const ok='Copied: ship answered '+Object.keys(r.ship).length+'/'+all.length;
  try{await navigator.clipboard.writeText(txt);m.textContent=ok}
  catch(e){const ta=document.createElement('textarea');ta.value=txt;document.body.append(ta);ta.select();try{document.execCommand('copy');m.textContent=ok}catch(_){m.textContent='Copy failed, see console';console.log(txt)}ta.remove()}};
// restore a previous server-side save when this browser has no answers yet
(async()=>{if(location.protocol==='file:'||Object.keys(st.ship).length)return;
  try{const r=await fetch('results-user.json'+(TOK?'?t='+encodeURIComponent(TOK):''));if(!r.ok)return;const j=await r.json();
    if(j&&j.ship&&Object.keys(j.ship).length){st.ship=j.ship;st.best=j.best||{};st.settled=j.settled||{};for(const k in (j.chips||{}))st.chips[k]=j.chips[k];st.notes=j.notes||{};render()}}catch(e){}})();
updateSettled();render();
</script></body></html>`;
}
