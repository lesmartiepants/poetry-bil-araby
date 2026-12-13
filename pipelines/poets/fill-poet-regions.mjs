/**
 * fill-poet-regions.mjs
 *
 * Fills poets.region (the poet page hero pattern, V1.6) for every poet who has none, with batched
 * Gemini calls. It never writes to the database: it writes a migration to review and apply separately.
 *
 * Usage (from repo root):
 *   node --env-file=.env pipelines/poets/fill-poet-regions.mjs [--limit N]
 *
 * Reads:  PROD_DATABASE_URL (one BEGIN READ ONLY select), GEMINI_API_KEY
 * Writes: supabase/migrations/<timestamp>_fill_poet_regions.sql
 *         pipelines/poets/reports/poet-regions.json (every answer, including "unknown", for review)
 *
 * Regions are limited to the keys the app maps to a pattern (REGION_PATTERN in
 * web/src/components/index.tsx). Anything else, or "unknown", is left empty, so the page
 * falls back to the era pattern as it does today.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import pg from 'pg';

if (process.argv.includes('--help')) {
  console.log('Usage: node pipelines/poets/fill-poet-regions.mjs [--limit N]');
  process.exit(0);
}

const REGIONS = ['Najd', 'Hijaz', 'Arabia', 'Iraq', 'Levant', 'Syria', 'Andalusia', 'Maghreb', 'Egypt', 'Yemen', 'Persia', 'Anatolia'];
const MODEL = 'gemini-2.5-flash';
const BATCH = 60;

const PROMPT = `You are a historian of Arabic poetry. For each poet below, give the region most associated with their life and work.
Choose exactly one of: ${REGIONS.join(', ')}, or "unknown".
- Najd: central Arabia (most pre-Islamic Bedouin poets). Hijaz: Mecca, Medina, Ta'if, the Red Sea coast.
- Arabia: elsewhere in the peninsula (Gulf, Bahrain, Oman, al-Ahsa) when neither Najd, Hijaz nor Yemen fits.
- Iraq: Baghdad, Basra, Kufa. Levant: Lebanon, Palestine, Jordan. Syria: Damascus, Aleppo, northern Syria.
- Andalusia: al-Andalus and Sicily. Maghreb: Morocco, Algeria, Tunisia, Libya. Persia: Khurasan, Iran, Central Asia.
- Answer "unknown" when the record is too thin to say; never guess from the name alone.
Return ONLY a JSON object mapping each id to its region.

Poets (id | Arabic name | English name | era | short bio):
`;

const argLimit = process.argv.indexOf('--limit');
const LIMIT = argLimit > 0 ? Number(process.argv[argLimit + 1]) : Infinity;

/** Reads every poet in one read-only transaction (PROD_DATABASE_URL is the transaction pooler: never a bare SET). */
async function readPoets(url) {
  const client = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
  await client.connect();
  try {
    await client.query('BEGIN READ ONLY');
    const { rows } = await client.query(
      `SELECT po.id::text AS id, po.name, po.name_en, po.bio_en, po.region, e.slug AS era
         FROM public.poets po LEFT JOIN public.eras e ON e.id = po.era_id ORDER BY po.id`);
    await client.query('COMMIT');
    return rows;
  } finally { await client.end(); }
}

async function ask(rows, apiKey) {
  const lines = rows.map((p) => [p.id, p.name, p.name_en ?? '', p.era ?? '', (p.bio_en ?? '').slice(0, 300)].join(' | '));
  const resp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify({
      contents: [{ parts: [{ text: PROMPT + lines.join('\n') }] }],
      generationConfig: { temperature: 0.1, responseMimeType: 'application/json' },
    }),
  });
  if (!resp.ok) throw new Error(`Gemini ${resp.status}: ${(await resp.text()).slice(0, 200)}`);
  const text = (await resp.json()).candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error('Gemini returned no text');
  return JSON.parse(text.replace(/^```json?\s*|\s*```$/g, ''));
}

const sql = (s) => `'${String(s).replace(/'/g, "''")}'`;

async function main() {
  const dbUrl = process.env.PROD_DATABASE_URL;
  const apiKey = process.env.GEMINI_API_KEY;
  if (!dbUrl || !apiKey) {
    console.error('Missing PROD_DATABASE_URL or GEMINI_API_KEY');
    process.exit(1);
  }
  const all = await readPoets(dbUrl);
  const todo = all.filter((p) => !p.region).slice(0, LIMIT);
  console.error(`${all.length} poets, ${all.length - all.filter((p) => !p.region).length} with a region; asking for ${todo.length}`);

  const answers = {};
  for (let i = 0; i < todo.length; i += BATCH) {
    const rows = todo.slice(i, i + BATCH);
    for (let attempt = 1; ; attempt++) {
      try { Object.assign(answers, await ask(rows, apiKey)); break; } catch (e) {
        console.error(`  batch ${i / BATCH + 1}, attempt ${attempt}: ${e.message}`);
        if (attempt === 3) throw e;
        await new Promise((r) => setTimeout(r, 2000 * attempt));
      }
    }
    console.error(`  ${Math.min(i + BATCH, todo.length)}/${todo.length}`);
  }

  const review = todo.map((p) => ({ id: p.id, name: p.name, name_en: p.name_en, era: p.era, region: answers[p.id] ?? 'missing' }));
  const filled = review.filter((r) => REGIONS.includes(r.region));
  const counts = Object.fromEntries([...REGIONS, 'unknown', 'other'].map((r) => [r, 0]));
  for (const r of review) counts[REGIONS.includes(r.region) || r.region === 'unknown' ? r.region : 'other']++;

  mkdirSync('pipelines/poets/reports', { recursive: true });
  writeFileSync('pipelines/poets/reports/poet-regions.json', JSON.stringify(review, null, 2));
  const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
  const file = `supabase/migrations/${stamp}_fill_poet_regions.sql`;
  writeFileSync(file, `-- Poet regions for the poet page hero pattern (V1.6), from ${MODEL} via pipelines/poets/fill-poet-regions.mjs.
-- Only poets with no region are touched; "unknown" answers are left empty (the era pattern stays).
UPDATE public.poets AS po SET region = v.region
FROM (VALUES
${filled.map((r, i) => `  (${sql(r.id)}, ${sql(r.region)})${i < filled.length - 1 ? ',' : ''} -- ${(r.name_en ?? '').replace(/\s+/g, ' ')} (${r.era ?? '-'})`).join('\n')}
) AS v(id, region)
WHERE po.id::text = v.id AND (po.region IS NULL OR po.region = '');
`);
  console.error(`Filled ${filled.length} of ${todo.length}:`, counts);
  console.error(`Wrote ${file} and pipelines/poets/reports/poet-regions.json (nothing was written to the database)`);
}

main().catch((e) => { console.error(e.message); process.exit(1); });
