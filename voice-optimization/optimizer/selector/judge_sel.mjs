// Gemini audio judge with the user's notes as an explicit rubric (idea d) + storytelling question.
// mode abs : one call per take, strict JSON of SPECIFIC defects (no "which is better").
// mode pair: one call per (poem, takeA, takeB, order): which sibling has fewer defects / tells the story better.
// Usage: node judge_sel.mjs abs <takesJson> [model]       takesJson: [{takeId,poemId,path}]
//        node judge_sel.mjs pair <pairsJson> [model]      pairsJson: [{poemId,a:{takeId,path},b:{takeId,path}}]  (both orders run)
// Output: runs/selector/judge-<mode>.json
import fs from 'node:fs';
import { gx, b64, SEL_RUNS, callsUsed } from './gx.mjs';
const [mode, inF, model = 'gemini-3.1-pro-preview'] = process.argv.slice(2);
const C = '/Users/siraj/github/poetry-bil-araby/.claude/worktrees/agent-adc2a70b5b2baf08c/voice-optimization/optimizer/candidates/';
const poems = {};
for (const f of fs.readdirSync(C).filter((x) => /round\d+-poems\.json$/.test(x))) for (const p of JSON.parse(fs.readFileSync(C + f, 'utf8')).poems) poems[p.id] = p;
const voc = JSON.parse(fs.readFileSync(SEL_RUNS + '/vocalized.json', 'utf8'));
const story = JSON.parse(fs.readFileSync(SEL_RUNS + '/story.json', 'utf8'));
const CONC = Number(process.env.JUDGE_CONC) || 4;

function poemBlock(id) {
  const p = poems[id]; const v = voc[id] || p.lines; const s = story[id] || [];
  return p.lines.map((_, i) => `${i + 1}. ${v[i]}   [weight ${s[i]?.weight ?? '?'}/5, ${s[i]?.role ?? ''}, expected: ${s[i]?.delivery ?? ''}]  // ${p.english?.[i] ?? ''}`).join('\n');
}
const RUBRIC = `You are a strict native-Arabic reviewer of recorded classical poetry recitations (Gemini TTS, male voice). A listener who loves slow, dramatic, storytelling recitation REJECTS a take for any of these defects:
1. TASHKEEL: wrong short vowels or wrong case endings (i'rab), especially on the LAST letter of a line, compared with the reference text below.
2. BREATHING: breaths that are too frequent, mid-phrase, or oddly placed or loud.
3. THEATRICAL: over-acted, exaggerated emotion or melodrama.
4. SING-SONG: a repetitive musical lilt or chant-like rise-and-fall that repeats every line regardless of meaning.
5. DROPPED/GARBLED: words skipped, repeated, swallowed or mispronounced; lines missing.
6. STORYTELLING (positive): the reciter changes pace and intensity ACROSS lines where the meaning calls for it (the turn, the climax, the grief line), per the weights given; lines slow or fast, dramatic or plain, where it matters; a flat uniform reading, or variation in the wrong places, is bad.`;
const SCHEMA = {
  type: 'OBJECT',
  properties: {
    tashkeel_errors: { type: 'INTEGER' }, tashkeel_notes: { type: 'STRING' },
    breathing_too_frequent: { type: 'INTEGER' }, theatrical: { type: 'INTEGER' }, sing_song: { type: 'INTEGER' },
    dropped_or_garbled: { type: 'INTEGER' }, storytelling: { type: 'INTEGER' },
    would_ship: { type: 'BOOLEAN' }, ship_confidence: { type: 'NUMBER' }, reason: { type: 'STRING' },
  },
  required: ['tashkeel_errors', 'breathing_too_frequent', 'theatrical', 'sing_song', 'dropped_or_garbled', 'storytelling', 'would_ship', 'ship_confidence', 'reason'],
};
const absPrompt = (id) => `${RUBRIC}\n\nReference poem (fully vocalized, with narrative weights):\n${poemBlock(id)}\n\nListen to the attached recitation and rate SPECIFIC defects. Scales are integers 1-5 (1 = none/perfectly absent, 5 = severe), except storytelling (1 = flat or misplaced, 5 = tells the story excellently), tashkeel_errors and dropped_or_garbled (counts, 0 = none). would_ship: would this listener approve it with no changes; ship_confidence 0-1. Be strict and concrete; reason in at most 2 sentences. Strict JSON only.`;
const PSCHEMA = {
  type: 'OBJECT',
  properties: {
    tashkeel_better: { type: 'STRING', enum: ['A', 'B', 'same'] }, breathing_better: { type: 'STRING', enum: ['A', 'B', 'same'] },
    less_theatrical_or_singsong: { type: 'STRING', enum: ['A', 'B', 'same'] }, fewer_dropped_words: { type: 'STRING', enum: ['A', 'B', 'same'] },
    storytelling_better: { type: 'STRING', enum: ['A', 'B', 'same'] }, overall_shippable: { type: 'STRING', enum: ['A', 'B', 'both', 'neither'] },
    better_overall: { type: 'STRING', enum: ['A', 'B', 'same'] }, reason: { type: 'STRING' },
  },
  required: ['tashkeel_better', 'breathing_better', 'less_theatrical_or_singsong', 'fewer_dropped_words', 'storytelling_better', 'overall_shippable', 'better_overall', 'reason'],
};
const pairPrompt = (id) => `${RUBRIC}\n\nReference poem (fully vocalized, with narrative weights):\n${poemBlock(id)}\n\nTwo takes of the SAME poem and voice follow: A then B. Compare them on each specific defect, then say which one the listener would ship. Ignore voice timbre (same voice). Strict JSON only.`;

async function pool(items, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: CONC }, async () => { while (i < items.length) { const it = items[i++]; await fn(it); } }));
}
const inp = JSON.parse(fs.readFileSync(inF, 'utf8'));
const outF = `${SEL_RUNS}/judge-${mode}${process.env.JUDGE_TAG || ''}.json`;
const out = fs.existsSync(outF) ? JSON.parse(fs.readFileSync(outF, 'utf8')) : {};
const save = () => fs.writeFileSync(outF, JSON.stringify(out, null, 1));
const cfg = (schema) => ({ temperature: 0, responseMimeType: 'application/json', responseSchema: schema });
if (mode === 'abs') {
  await pool(inp.filter((t) => !out[t.takeId]), async (t) => {
    const r = await gx(model, { contents: [{ parts: [{ inlineData: { mimeType: 'audio/wav', data: b64(t.path) } }, { text: absPrompt(t.poemId) }] }], generationConfig: cfg(SCHEMA) }, 'judge-abs');
    try { out[t.takeId] = JSON.parse(r.text); } catch { console.log('FAIL', t.takeId, r.status, r.err); }
    save();
  });
} else {
  const jobs = [];
  for (const p of inp) for (const [x, y, o] of [[p.a, p.b, 'AB'], [p.b, p.a, 'BA']]) jobs.push({ p, x, y, o, key: `${p.poemId}|${p.a.takeId}|${p.b.takeId}|${o}` });
  await pool(jobs.filter((j) => !out[j.key]), async (j) => {
    const r = await gx(model, { contents: [{ parts: [{ text: 'Take A:' }, { inlineData: { mimeType: 'audio/wav', data: b64(j.x.path) } }, { text: 'Take B:' }, { inlineData: { mimeType: 'audio/wav', data: b64(j.y.path) } }, { text: pairPrompt(j.p.poemId) }] }], generationConfig: cfg(PSCHEMA) }, 'judge-pair');
    try { out[j.key] = JSON.parse(r.text); } catch { console.log('FAIL', j.key, r.status, r.err); }
    save();
  });
}
console.log('done', Object.keys(out).length, 'calls used', callsUsed());
