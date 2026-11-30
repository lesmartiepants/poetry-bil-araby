// Text-only call per poem: narrative/emotional weight of each line + expected delivery. Cached.
// Output: runs/selector/story.json {poemId: [{line, weight(1-5), role, delivery}]}
// Usage: node story.mjs [poemsJson ...]   (default: round3 + round4 poems; extra files accepted for new rounds)
import fs from 'node:fs';
import { gx, SEL_RUNS } from './gx.mjs';
const P = '/Users/siraj/github/poetry-bil-araby/.claude/worktrees/agent-adc2a70b5b2baf08c/voice-optimization/optimizer/candidates/';
const files = process.argv.slice(2).length ? process.argv.slice(2) : [P + 'round3-poems.json', P + 'round4-poems.json'];
const poems = [];
for (const f of files) poems.push(...JSON.parse(fs.readFileSync(f, 'utf8')).poems);
const outF = SEL_RUNS + '/story.json';
const out = fs.existsSync(outF) ? JSON.parse(fs.readFileSync(outF, 'utf8')) : {};
const MODEL = 'gemini-3.8-flash';
for (const p of poems) {
  if (out[p.id]) continue;
  const strip = (s) => s.replace(/[ً-ٰٟ]/g, '');
  const body = p.lines.map((l, i) => `${i + 1}. ${strip(l)}${p.english ? '   // ' + p.english[i] : ''}`).join('\n');
  const prompt = `Below is a classical Arabic poem, one line (hemistich) per row, with an English gloss. A great reciter performs it as a story: pace and intensity change where the meaning calls for it. For EACH line give: "weight" (integer 1-5: 1 = quiet setup/connective, 5 = the emotional peak, turn, climax or punchline), "role" (one of setup, build, turn, climax, release, aside, closing), and "delivery" (one of slower_heavier, faster_lighter, building, steady, hushed). Use the meaning, not the line position. Use the full range of weights; not every line can be 5. Return strict JSON {"lines":[{"line":1,"weight":n,"role":"...","delivery":"..."},...]} with exactly ${p.lines.length} entries.\n\nTitle: ${p.title}\nPoet: ${p.poet}\n\n${body}`;
  const r = await gx(MODEL, { contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0, responseMimeType: 'application/json' } }, 'story');
  try { const j = JSON.parse(r.text); if (j.lines?.length === p.lines.length) out[p.id] = j.lines; else console.log('bad len', p.id); } catch { console.log('parse fail', p.id, r.status, r.err); }
  fs.writeFileSync(outF, JSON.stringify(out, null, 1));
}
console.log(Object.keys(out).length, 'poems with story weights');
