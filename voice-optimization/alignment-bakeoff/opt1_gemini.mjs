// Option 1: gemini-3.5-transcribe with word timestamps (Interactions API, inline audio).
// Usage: node opt1_gemini.mjs <id|all> ; caches raw responses in $OUT/opt1_raw/<id>.json (1 call per file).
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
const B = '/Users/siraj/.claude/jobs/0510d406/tmp/bakeoff';
const items = JSON.parse(readFileSync(`${B}/data/items.json`)).filter((i) => i.file);
const key = process.env.GEMINI_API_KEY;
mkdirSync(`${B}/out/opt1_raw`, { recursive: true });
const want = process.argv[2];
let calls = 0;
for (const it of items) {
  if (want !== 'all' && it.id !== want) continue;
  const f = `${B}/out/opt1_raw/${it.id}.json`;
  if (existsSync(f)) continue;
  const body = {
    model: 'models/gemini-3.5-transcribe',
    input: [{ type: 'audio', data: readFileSync(it.file).toString('base64'), mime_type: 'audio/m4a' }],
    generation_config: { transcription_config: { mode: { type: 'verbatim', timestamp_granularities: ['word'] } } },
  };
  const t = Date.now();
  const r = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body),
  });
  const text = await r.text(); calls++;
  writeFileSync(f, JSON.stringify({ status: r.status, ms: Date.now() - t, body: (() => { try { return JSON.parse(text); } catch { return text; } })() }));
  console.log(it.id, r.status, Date.now() - t, 'ms', text.slice(0, 200).replace(key, '***'));
  if (r.status !== 200) break;
}
