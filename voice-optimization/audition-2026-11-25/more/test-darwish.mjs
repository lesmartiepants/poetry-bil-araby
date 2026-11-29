import {chromium,webkit} from '/Users/siraj/github/poetry-bil-araby/.claude/worktrees/agent-afa87bf9574668cdf/web/node_modules/playwright/index.mjs';
import assert from 'node:assert/strict';
for(const [engine,opts] of [[chromium,{channel:'chrome'}],[webkit,{}]]){
 const browser=await engine.launch(opts);
 try{
  const page=await browser.newPage({viewport:{width:390,height:850}});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto('file:///Users/siraj/Downloads/recitation-voice-preview.html');
  assert.equal(await page.locator('#excerpt option').count(),5);
  assert.equal(await page.locator('.voice:visible').count(),16);
  await page.locator('#excerpt').selectOption('85954');
  assert.equal(await page.locator('#poem p').count(),8);
  assert.match(await page.locator('#poem-credit').innerText(),/Mahmoud Darwish.*Modern verse/);
  assert.equal(await page.locator('#prompt').inputValue(),'live');
  const names=await page.locator('.name').allTextContents();
  const play=async name=>{
    await page.getByRole('button',{name:'Play '+name,exact:true}).click();
    await page.waitForFunction(name=>{
      const a=document.querySelector('audio');
      return document.querySelector('#current').textContent===name&&a.duration>11&&a.currentTime>.03&&!a.paused;
    },name,{timeout:8000});
  };
  for(const name of (engine===chromium?names:['Zephyr','Orus'])) await play(name);
  await page.getByText('Shortlisted only').click();
  assert.deepEqual(await page.locator('.voice:visible .name').allTextContents(),['Zephyr','Leda','Autonoe','Sulafat','Orus']);
  await page.locator('h1').click();
  await page.keyboard.press('ArrowRight');
  await page.waitForFunction(()=>document.querySelector('#current').textContent==='Zephyr'&&!document.querySelector('audio').paused);
  assert.equal(await page.locator('#excerpt').inputValue(),'85954');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  assert.deepEqual(errors,[]);
  console.log(engine.name(),'Darwish playback and shortlist verified');
 }finally{await browser.close();}
}
