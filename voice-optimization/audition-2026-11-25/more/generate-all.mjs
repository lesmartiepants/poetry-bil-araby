import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=dirname(fileURLToPath(import.meta.url));
const repo='/Users/siraj/github/poetry-bil-araby/.claude/worktrees/agent-afa87bf9574668cdf';
const {TTS_VOICES,pcmToWav}=await import('file://'+repo+'/server/redesign2.js');
const {LIVE_SYSTEM_INSTRUCTION}=await import('file://'+repo+'/src/prompts.js');
const api='https://poetry-bil-araby-2mb0.onrender.com';
const model='gemini-3.8-flash-tts';
const specs=[
  {id:'85909',count:8,mood:'Resolve and ambition'},
  {id:'69720',count:14,mood:'Somber reflection on fallen power'},
  {id:'46151',count:24,mood:'Playful defiance'},
  {id:'85954',count:8,mood:'Longing for home and family',form:'Modern verse'},
];
const poems=await Promise.all(specs.map(async spec=>{
 const r=await fetch(api+'/api/v2/poems/'+spec.id,{signal:AbortSignal.timeout(20000)});
 if(!r.ok) throw new Error(spec.id+' HTTP '+r.status);
 const p=await r.json();
 const lines=p.lines.slice(0,spec.count).map(line=>line.ar);
 if(lines.length!==spec.count) throw new Error('Wrong line count for '+spec.id);
 const dir=root+'/'+spec.id;
 mkdirSync(dir,{recursive:true});
 return {...spec,title:p.titleEn,poet:p.poetEn,lines,dir};
}));
writeFileSync(root+'/poems.json',JSON.stringify(poems));
const favorites=['Zephyr','Leda','Autonoe','Sulafat','Orus'];
const voices=[...favorites,...TTS_VOICES.filter(voice=>!favorites.includes(voice))];
const jobs=voices.flatMap(voice=>poems.map(poem=>({voice,poem})));
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const failures=[];
async function generate({voice,poem}){
 const path=poem.dir+'/'+voice;
 if(existsSync(path+'.json')&&existsSync(path+'.wav')) return;
 for(let attempt=0;attempt<4;attempt++){
  try {
   const r=await fetch(api+'/api/ai/'+model+'/generateContent',{
    method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({
     contents:[{parts:[{text:poem.lines.join('\n'),speech_metadata:{style:LIVE_SYSTEM_INSTRUCTION}}]}],
     generationConfig:{responseModalities:['AUDIO'],speechConfig:{voiceConfig:{prebuiltVoiceConfig:{voiceName:voice}}}},
    }),signal:AbortSignal.timeout(115000),
   });
   const j=await r.json();
   const item=j.candidates?.[0];
   const part=item?.content?.parts?.find(p=>p.inlineData)?.inlineData;
   if(!r.ok||!part?.data||item.finishReason==='MAX_TOKENS'){
    const detail=(j.error?.message||item?.finishReason||'No audio').slice(0,220);
    if(r.status>=400&&r.status<500&&r.status!==429){
      failures.push([poem.id,voice,r.status,detail]);
      return;
    }
    throw new Error(r.status+' '+detail);
   }
   const audio=Buffer.from(part.data,'base64');
   const rate=Number(part.mimeType?.match(/rate=(\d+)/)?.[1]||24000);
   const wav=/wav/i.test(part.mimeType||'')||audio.subarray(0,4).toString()==='RIFF'?audio:pcmToWav(audio,rate);
   writeFileSync(path+'.wav',wav);
   writeFileSync(path+'.json',JSON.stringify({voice,model,style:'production-live',finish:item.finishReason}));
   console.log(poem.id,voice,(wav.length/48000).toFixed(1)+'s');
   return;
  }catch(error) {
   console.error(poem.id,voice,error.message);
   if(attempt===3){failures.push([poem.id,voice,error.message]);return;}
   await pause(2500*(attempt+1));
  }
 }
}
await Promise.all(Array.from({length:6},async()=>{
 for(let job=jobs.shift();job;job=jobs.shift()) await generate(job);
}));
console.log('Failures',JSON.stringify(failures));
if(failures.length) process.exitCode=1;
