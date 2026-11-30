// Diacritized transcription of each take (idea a). No reference shown to the model (avoids echoing it).
// Usage: node transcribe.mjs <model> <outName> [takeId ...]   (takes default: all labelled Enceladus+Sulafat)
// Output: runs/selector/<outName>.json {takeId: text}
import fs from 'node:fs';
import { gx, b64, SEL_RUNS, callsUsed } from './gx.mjs';
const [model, outName, ...only] = process.argv.slice(2);
const R = '/Users/siraj/github/poetry-bil-araby/voice-optimization/optimizer/runs/';
const takes = JSON.parse(fs.readFileSync(SEL_RUNS + '/takes.json', 'utf8')); // [{takeId,path}]
const outF = `${SEL_RUNS}/${outName}.json`;
const out = fs.existsSync(outF) ? JSON.parse(fs.readFileSync(outF, 'utf8')) : {};
const PROMPT = `Transcribe this recitation of classical Arabic poetry WITH FULL TASHKEEL, writing every short vowel, sukun, shadda and tanwin exactly as the speaker actually pronounces it. Do NOT correct the speaker: if a vowel or case ending (i'rab) is pronounced incorrectly, or a line-final vowel is dropped or changed, write what is actually said. Do not add words that were not spoken. Put each line/hemistich on its own line. Output only the Arabic text.`;
for (const t of takes) {
  if (only.length && !only.includes(t.takeId)) continue;
  if (out[t.takeId]) continue;
  const r = await gx(model, { contents: [{ parts: [{ inlineData: { mimeType: 'audio/wav', data: b64(t.path) } }, { text: PROMPT }] }], generationConfig: { temperature: 0 } }, 'transcribe');
  if (r.text) out[t.takeId] = r.text.trim(); else console.log('FAIL', t.takeId, r.status, r.err);
  fs.writeFileSync(outF, JSON.stringify(out, null, 1));
}
console.log('done', Object.keys(out).length, 'calls used', callsUsed());
