// Ship-mode review page (round 3): one poem per screen, every take of that poem as an unlabelled, shuffled card
// with a large Ship-it Yes/No toggle as the main control. Results JSON:
//   {round, mode:'ship', ship:{takeId:bool}, best:{poemId:takeId}, chips:{takeId:[...]}, notes:{takeId:str},
//    takes:{takeId:{arm,voice,temp,model,via,poemId}}}
import { CHIPS } from './pairwise.mjs';

export function shipHtml(data) {
  const j = JSON.stringify(data).replace(/</g, '\\u003c');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Voice ship review ${data.track}-r${data.round}</title><style>
:root{--bg:#121212;--card:#1d1d1d;--line:#333;--fg:#eee;--dim:#9a9a9a;--acc:#e0b84c;--bad:#ff6b6b;--ok:#6fcf86}
*{box-sizing:border-box}body{margin:0 auto;background:var(--bg);color:var(--fg);font:16px/1.5 system-ui,sans-serif;padding:12px;max-width:780px}
h1{font-size:18px;margin:0}.top{position:sticky;top:0;background:var(--bg);padding:8px 0;z-index:5;border-bottom:1px solid var(--line)}
#counter{font-size:20px;font-weight:700;color:var(--acc)}#where{color:var(--dim);font-size:13px}.prog{height:8px;background:#2a2a2a;border-radius:4px;margin:6px 0}.prog i{display:block;height:100%;background:var(--ok);border-radius:4px;width:0}
.feel{display:inline-block;background:#2b2b2b;border-radius:14px;padding:3px 12px;color:var(--acc);font-size:15px;margin:6px 0}
.poem{direction:rtl;white-space:pre-line;font:21px/1.9 'Amiri','Noto Naskh Arabic',serif;background:var(--card);border-radius:8px;padding:10px 14px;margin:6px 0;max-height:28vh;overflow:auto}
.en{white-space:pre-line;font:14px/1.6 Georgia,serif;color:#aaa;background:var(--card);border-radius:8px;padding:8px 14px;margin:0 0 8px;max-height:20vh;overflow:auto}
.clip{background:var(--card);border:3px solid var(--line);border-radius:14px;padding:12px;margin:12px 0}.clip.yes{border-color:var(--ok)}.clip.no{border-color:var(--bad)}.clip.unans{border-color:var(--acc)}
.clip h3{margin:0 0 8px;font-size:18px;display:flex;justify-content:space-between;align-items:center}
audio{width:100%;height:40px}
button{font:inherit;background:#262626;color:var(--fg);border:1px solid var(--line);border-radius:12px;padding:10px 14px;min-height:48px;cursor:pointer;touch-action:manipulation}
.ship{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:10px 0}.ship button{min-height:76px;font-size:26px;font-weight:700;border-width:2px}
.ship .y.on{background:var(--ok);color:#0b0b0b;border-color:var(--ok)}.ship .n.on{background:var(--bad);color:#0b0b0b;border-color:var(--bad)}
.q{font-size:14px;color:var(--acc);font-weight:600}
.star{min-height:40px;padding:4px 12px;font-size:15px}.star.on{background:var(--acc);color:#111;border-color:var(--acc)}
.chips{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0}.chips button{min-height:36px;padding:4px 11px;border-radius:18px;font-size:13px}.chips button.on{background:#3b5bdb;border-color:#3b5bdb}
textarea.note{width:100%;background:#111;color:var(--fg);border:1px solid var(--line);border-radius:8px;padding:8px;font:inherit}
.nav{display:flex;gap:10px;margin:12px 0}.nav button{flex:1}.bar{position:sticky;bottom:0;background:var(--bg);padding:10px 0;border-top:1px solid var(--line);display:flex;gap:10px;align-items:center}
#copy{background:var(--acc);color:#111;border-color:var(--acc);font-weight:700}#msg{color:var(--ok);font-size:13px}.hint{color:var(--dim);font-size:12px}
</style></head><body>
<div class="top"><h1>Voice review, round ${data.round}: ship or not?</h1><div id="counter"></div><div class="prog"><i id="pbar"></i></div><div id="where"></div></div>
<div><span class="feel" id="feel"></span></div>
<div class="poem" id="poem"></div><div class="en" id="en"></div>
<div id="clips"></div>
<div class="nav"><button id="prev">Prev poem (.)</button><button id="next">Next poem (/)</button></div>
<div class="hint">Every clip needs Yes or No: would you ship this reading? Star is optional, one per poem: the best of this poem. Keys: . previous poem, / next poem.</div>
<div class="bar"><button id="copy">Copy results JSON</button><span id="msg"></span></div>
<script>
const D=${j};
const CHIPS=${JSON.stringify(CHIPS)};
const KEY='review-ship-'+D.track+'-'+D.round;
let st={};try{st=JSON.parse(localStorage.getItem(KEY)||'{}')}catch(e){}
st.ship=st.ship||{};st.best=st.best||{};st.chips=st.chips||{};st.notes=st.notes||{};
const save=()=>{try{localStorage.setItem(KEY,JSON.stringify(st))}catch(e){}};
const $=id=>document.getElementById(id);
const all=D.groups.flatMap(g=>g.takes);
let gi=0;try{gi=Math.min(D.groups.length-1,Math.max(0,+(localStorage.getItem(KEY+'-i')||0)))}catch(e){}
const answered=()=>all.filter(t=>st.ship[t.id]!=null).length;
const players=[];
const cards=[];
function head(){const g=D.groups[gi];
  $('counter').textContent='ship answered '+answered()+'/'+all.length;
  $('pbar').style.width=(100*answered()/Math.max(1,all.length))+'%';
  $('where').textContent='Poem '+(gi+1)+' of '+D.groups.length+' | '+g.poemId+(g.title?' - '+g.title:'')+(g.poet?' ('+g.poet+')':'')+' | answered here '+g.takes.filter(t=>st.ship[t.id]!=null).length+'/'+g.takes.length;}
function paint(){head();const g=D.groups[gi];for(const r of cards){const v=st.ship[r.id];
  r.c.className='clip '+(v===true?'yes':v===false?'no':'unans');r.q.textContent='Ship it?'+(v==null?' (needed)':'');
  r.yes.className='y'+(v===true?' on':'');r.no.className='n'+(v===false?' on':'');
  const best=st.best[g.poemId]===r.id;r.sb.className='star'+(best?' on':'');r.sb.textContent=best?'Best for this poem':'Best? (optional)';
  const cur=st.chips[r.id]||[];r.chips.forEach(b=>{b.className=cur.includes(b.textContent)?'on':''})}}
function render(){const g=D.groups[gi];head();
  $('feel').textContent='Feeling: '+(g.feeling||'');
  $('poem').textContent=g.lines.join('\\n');$('en').textContent=(g.english||[]).join('\\n');$('en').hidden=!(g.english||[]).length;
  const host=$('clips');players.length=0;host.textContent='';cards.length=0;
  g.takes.forEach((t,ix)=>{const v=st.ship[t.id];
    const c=document.createElement('div');c.className='clip '+(v===true?'yes':v===false?'no':'unans');
    const h=document.createElement('h3');const nm=document.createElement('span');nm.textContent='Clip '+(ix+1);h.append(nm);
    const sb=document.createElement('button');sb.className='star'+(st.best[g.poemId]===t.id?' on':'');sb.textContent=st.best[g.poemId]===t.id?'Best for this poem':'Best? (optional)';
    sb.onclick=()=>{if(st.best[g.poemId]===t.id)delete st.best[g.poemId];else st.best[g.poemId]=t.id;save();paint()};h.append(sb);c.append(h);
    const a=document.createElement('audio');a.controls=true;a.preload='none';a.src=t.src;a.addEventListener('play',()=>players.forEach(p=>{if(p!==a)p.pause()}));players.push(a);c.append(a);
    const q=document.createElement('div');q.className='q';q.textContent='Ship it?'+(v==null?' (needed)':'');c.append(q);
    const sh=document.createElement('div');sh.className='ship';
    const btn={};for(const [val,txt,cl] of [[true,'YES, ship it','y'],[false,'NO','n']]){const b=document.createElement('button');b.className=cl+(v===val?' on':'');b.textContent=txt;
      b.onclick=()=>{if(st.ship[t.id]===val)delete st.ship[t.id];else st.ship[t.id]=val;save();paint()};sh.append(b);btn[cl]=b}
    c.append(sh);
    const ch=document.createElement('div');ch.className='chips';const cur=st.chips[t.id]||(st.chips[t.id]=[]);const chipBtns=[];
    for(const name of CHIPS){const b=document.createElement('button');b.textContent=name;if(cur.includes(name))b.className='on';
      b.onclick=()=>{const k=cur.indexOf(name);if(k>=0)cur.splice(k,1);else cur.push(name);save();paint()};ch.append(b);chipBtns.push(b)}
    c.append(ch);
    const n=document.createElement('textarea');n.className='note';n.rows=1;n.placeholder='Note (optional)';n.value=st.notes[t.id]||'';n.oninput=()=>{st.notes[t.id]=n.value;save()};c.append(n);
    cards.push({id:t.id,c,q,sb,yes:btn.y,no:btn.n,chips:chipBtns});host.append(c)});
  $('prev').disabled=gi===0;$('next').disabled=gi===D.groups.length-1;
  try{localStorage.setItem(KEY+'-i',gi)}catch(e){}}
const go=d=>{const j=gi+d;if(j>=0&&j<D.groups.length){players.forEach(p=>p.pause());gi=j;render();scrollTo(0,0)}};
$('prev').onclick=()=>go(-1);$('next').onclick=()=>go(1);
document.addEventListener('keydown',e=>{if(e.target.tagName==='TEXTAREA'||e.metaKey||e.ctrlKey||e.altKey)return;if(e.key==='.')go(-1);else if(e.key==='/'){e.preventDefault();go(1)}});
function results(){const takes={},chips={},notes={};
  for(const g of D.groups)for(const t of g.takes){takes[t.id]={arm:t.arm,voice:t.voice,temp:t.temp,model:t.model,via:t.via,poemId:g.poemId,take:t.take};
    if((st.chips[t.id]||[]).length)chips[t.id]=[...st.chips[t.id]];if(st.notes[t.id])notes[t.id]=st.notes[t.id]}
  return{round:D.round,mode:'ship',ship:{...st.ship},best:{...st.best},chips,notes,takes}}
window.__results=results;
$('copy').onclick=async()=>{const r=results(),txt=JSON.stringify(r,null,2),m=$('msg');const ok='Copied: ship answered '+Object.keys(r.ship).length+'/'+all.length;
  try{await navigator.clipboard.writeText(txt);m.textContent=ok}
  catch(e){const ta=document.createElement('textarea');ta.value=txt;document.body.append(ta);ta.select();try{document.execCommand('copy');m.textContent=ok}catch(_){m.textContent='Copy failed, see console';console.log(txt)}ta.remove()}};
render();
</script></body></html>`;
}
