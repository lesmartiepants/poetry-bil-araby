import {chromium,webkit} from '/Users/siraj/github/poetry-bil-araby/.claude/worktrees/agent-afa87bf9574668cdf/web/node_modules/playwright/index.mjs';
import assert from 'node:assert/strict';
const file='file:///Users/siraj/Downloads/recitation-voice-preview.html';
const favorites=['Zephyr','Leda','Autonoe','Sulafat','Orus'];
for(const [engine,opts] of [[chromium,{channel:'chrome'}],[webkit,{}]]){
 const b=await engine.launch(opts);
 try{
  const p=await b.newPage({viewport:{width:390,height:850}});
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  await p.goto(file);
  assert.equal(await p.locator('.voice:visible').count(),16);
  assert.equal(await p.locator('#prompt').inputValue(),'live');
  assert.equal(await p.locator('#excerpt option').count(),4);
  const names=await p.locator('.name').allTextContents();
  for(const name of names){
    assert.equal(await p.getByRole('button',{name:'Shortlist '+name,exact:true}).getAttribute('aria-pressed'),String(favorites.includes(name)));
  }
  const current=()=>p.locator('#current').innerText();
  const nowPlaying=(name,min=0)=>p.waitForFunction(({name,min})=>{
    const a=document.querySelector('audio');
    return document.querySelector('#current').textContent===name&&a.duration>=min&&a.currentTime>.03&&!a.paused;
  },{name,min},{timeout:5000});
  await p.keyboard.press('ArrowRight');
  await nowPlaying('Zephyr');
  const choose=async(id,lines,time)=>{
   const previous=await current();
   await p.locator('#excerpt').selectOption(id);
   assert.equal(await p.locator('#poem p').count(),lines);
   await nowPlaying(previous,time);
   if(id!=='86021')assert.equal(await p.locator('#prompt option[value=audition]').evaluate(option=>option.disabled),true);
  };
  for(const [id,lines,time] of [['85909',8,19],['69720',14,35],['46151',24,58]]){
   await choose(id,lines,time);
   if(engine===chromium) for(const name of names){
    if(name===await current())continue;
    await p.getByRole('button',{name:'Play '+name,exact:true}).click();
    await nowPlaying(name,time);
   }
  }
  await p.getByText('Shortlisted only').click();
  assert.equal(await p.locator('.voice:visible').count(),5);
  if(await current()!=='Orus') {
   await p.getByRole('button',{name:'Play Orus',exact:true}).click();
   await nowPlaying('Orus',58);
  }
  await p.locator('h1').click();
  await p.keyboard.press('ArrowRight');
  await nowPlaying('Zephyr',58);
  await p.keyboard.press('ArrowLeft');
  await nowPlaying('Orus',58);
  await choose('86021',4,10);
  assert.equal(await p.locator('#prompt option[value=audition]').evaluate(option=>option.disabled),false);
  await p.locator('#prompt').selectOption('audition');
  await nowPlaying('Orus',10);
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await p.setViewportSize({width:1200,height:880});
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  assert.deepEqual(errors,[]);
  console.log(engine.name(), 'passed');
 } finally {await b.close();}
}
