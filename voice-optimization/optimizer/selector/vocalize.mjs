// Reference tashkeel: ask Gemini to fully vocalize each poem (source tashkeel is partial and sometimes wrong).
// Output: runs/selector/vocalized.json  {poemId: [line,...]}
import fs from 'node:fs';
import { gx, SEL_RUNS } from './gx.mjs';
const P = '/Users/siraj/github/poetry-bil-araby/.claude/worktrees/agent-adc2a70b5b2baf08c/voice-optimization/optimizer/candidates/';
const strip = (s) => s.replace(/[ً-ٰٟ]/g, '');
const poems = [];
for (const f of ['round3-poems.json', 'round4-poems.json']) poems.push(...JSON.parse(fs.readFileSync(P + f, 'utf8')).poems);
const outF = SEL_RUNS + '/vocalized.json';
const out = fs.existsSync(outF) ? JSON.parse(fs.readFileSync(outF, 'utf8')) : {};
const MODEL = process.env.VOC_MODEL || 'gemini-3.1-pro-preview';
for (const p of poems) {
  if (out[p.id]) continue;
  const lines = p.lines.map(strip);
  const prompt = `You are an expert in classical Arabic prosody and grammar (nahw, sarf, 'arud). Add FULL tashkeel (fatha, damma, kasra, sukun, shadda, tanwin) to every letter of this classical Arabic poem, exactly as a skilled reciter would pronounce it, with correct case endings (i'rab) on every word, including the last word of each line (pausal forms are NOT wanted: give the full i'rab/rhyme vowel). Keep the words and letters unchanged. Each hemistich/line is separate. Return strict JSON: {"lines":["...", ...]} with exactly ${lines.length} strings in the same order.\n\n` + lines.map((l, i) => `${i + 1}. ${l}`).join('\n');
  const r = await gx(MODEL, { contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0, responseMimeType: 'application/json' } }, 'vocalize');
  try { const j = JSON.parse(r.text); if (j.lines?.length === lines.length) out[p.id] = j.lines; else console.log('bad len', p.id); } catch { console.log('parse fail', p.id, r.status, r.err); }
  fs.writeFileSync(outF, JSON.stringify(out, null, 1));
}
console.log(Object.keys(out).length, 'poems vocalized');
