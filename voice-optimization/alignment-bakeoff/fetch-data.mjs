// Pull reference rows (SELECT only), audio and displayed lines. Never prints secrets.
import pg from 'pg';
import { writeFileSync } from 'node:fs';
import { splitLines } from '../../server/redesign2.js';
import { textHash } from '../../server/word-alignment.js';
const OUT = process.argv[2];
const c = new pg.Client({ connectionString: process.env.PROD_DATABASE_URL, ssl: { rejectUnauthorized: false } });
await c.connect();
const { rows } = await c.query(`SELECT a.poem_id, a.voice, a.path, a.duration, a.word_alignment,
  COALESCE(p.diacritized_content, p.content) AS arabic FROM poem_audio a JOIN poems p ON p.id=a.poem_id
  WHERE a.word_alignment IS NOT NULL ORDER BY a.poem_id, a.voice`);
await c.end();
const base = process.env.SUPABASE_PROJECT_URL;
const items = [];
for (const r of rows) {
  const lines = splitLines(r.arabic);
  const ok = textHash(lines) === r.word_alignment.textHash;
  const it = { id: `${r.poem_id}_${r.voice}`, poem_id: r.poem_id, voice: r.voice, path: r.path, duration: Number(r.duration), lines, hashOk: ok, ref: r.word_alignment };
  if (ok && !r.path.endsWith('.wav')) {
    const res = await fetch(`${base}/storage/v1/object/public/recitations/${r.path}`);
    if (res.ok) { const f = `${OUT}/${it.id}.${r.path.split('.').pop()}`; writeFileSync(f, Buffer.from(await res.arrayBuffer())); it.file = f; }
  }
  items.push(it);
}
writeFileSync(`${OUT}/items.json`, JSON.stringify(items));
console.log(items.length, 'rows;', items.filter(i=>i.hashOk).length, 'hash ok;', items.filter(i=>i.file).length, 'audio');
