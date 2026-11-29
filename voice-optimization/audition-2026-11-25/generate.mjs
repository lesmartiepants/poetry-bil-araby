import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=dirname(fileURLToPath(import.meta.url));
const here='/Users/siraj/github/poetry-bil-araby/.claude/worktrees/agent-afa87bf9574668cdf';
const {TTS_VOICES,pcmToWav}=await import('file://'+here+'/server/redesign2.js');
const prompt=readFileSync(here+'/server/redesign2.js','utf8').match(/const TTS_DELIVERY\s*=\s*'([^']+)'/)[1];
const base='https://poetry-bil-araby-2mb0.onrender.com';
const model=process.env.VOICE_MODEL||'gemini-3.8-flash-tts';
const revision='structured-style';
const style=prompt.replace(/^اقرأ /,'').replace(/ النص للتلاوة:$/,'');
const poem=await (await fetch(base+'/api/v2/poems/86021',{signal:AbortSignal.timeout(15000)})).json();
const lines=poem.lines.map(l=>l.ar);
if(lines.length!==4) throw new Error('Expected the four-line audition poem');
writeFileSync(root+'/poem.json',JSON.stringify({model,lines,voices:TTS_VOICES,title:poem.titleEn,titleAr:poem.titleAr}));
const jobs=process.argv.slice(2);
const queue=jobs.length?jobs.slice():TTS_VOICES.slice();
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function generate(voice) {
 const path=root+'/'+voice;
 if(existsSync(path+'.json')&&existsSync(path+'.wav')) {
  if(JSON.parse(readFileSync(path+'.json','utf8')).revision===revision) return;
 }
 const start=performance.now();
 for(let attempt=0;attempt<3;attempt++){
  try{
   const res=await fetch(base+'/api/ai/'+model+'/generateContent',{
    method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({contents:[{parts:[{text:lines.join('\n'),speech_metadata:{style}}]}],generationConfig:{responseModalities:['AUDIO'],speechConfig:{voiceConfig:{prebuiltVoiceConfig:{voiceName:voice}}}}}),
    signal:AbortSignal.timeout(90000)
   });
   const j=await res.json();
   const inline=j.candidates?.[0]?.content?.parts?.find(p=>p.inlineData)?.inlineData;
   if(!res.ok||!inline?.data) {
    const error=String(j.error?.message||j.candidates?.[0]?.finishReason||'No audio').slice(0,400);
    const retry=(res.status===429||res.status>=500||res.ok)&&attempt<2;
    console.error(voice,res.status,error,retry?'retrying':'failed');
    if(!retry) return;
    await wait((attempt+1)*2000); continue;
   }
   const pcm=Buffer.from(inline.data,'base64');
   const rate=Number(inline.mimeType?.match(/rate=(\d+)/)?.[1]||24000);
   if(/wav/i.test(inline.mimeType||'')){
    writeFileSync(path+'.wav',pcm);
   } else {
    if(!/pcm|l16/i.test(inline.mimeType||'')) throw new Error('Unexpected MIME '+inline.mimeType);
    writeFileSync(path+'.wav',pcmToWav(pcm,rate));
   }
   writeFileSync(path+'.json',JSON.stringify({voice,model,revision,duration:pcm.length/2/rate,usage:j.usageMetadata}));
   console.log(voice,model,(pcm.length/2/rate).toFixed(2)+'s audio',Math.round((performance.now()-start)/1000)+'s elapsed');
   return;
  }catch(error) {
   console.error(voice,error.message);
   if(attempt===2) return;
   await wait((attempt+1)*2000);
  }
 }
}
await generate(queue.shift());
if(!jobs.length&&TTS_VOICES.every(v=>!existsSync(root+'/'+v+'.json'))) {
 throw new Error('First voice failed; check model availability before continuing.');
}
await Promise.all(Array.from({length:3},async()=>{
 for(let voice=queue.shift();voice;voice=queue.shift()) await generate(voice);
}));
