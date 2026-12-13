/**
 * Write the option-2 (subtractive) tashkeel to poems.diacritized_content, guarded and backed up.
 *
 * Usage: node --env-file=/path/to/.env scripts/apply-tashkeel-option2.mjs SNAPSHOT.jsonl OPTION2.jsonl [--apply]
 *   SNAPSHOT.jsonl  the export the candidate was built from ({id, content, diacritized_content})
 *   OPTION2.jsonl   tashkeel-subtractive.py output ({id, text, changed})
 * Without --apply it only reports what would change. With --apply it:
 *   1. backs up every changed row to archive.diacritized_content_option2_20261209 (created once, never overwritten);
 *   2. updates in batches of 500, one transaction each, only where diacritized_content still equals the snapshot
 *      (a row edited since the export is skipped and reported, never overwritten);
 *   3. re-reads the rows and reports any that do not match the candidate.
 * PROD_DATABASE_URL is a transaction pooler: no session SET, everything inside explicit transactions.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const pg = require(process.env.PG_MODULE ?? 'pg');

const [snapshotPath, candidatePath] = process.argv.slice(2);
const apply = process.argv.includes('--apply');
const BACKUP = 'archive.diacritized_content_option2_20261209';
const BATCH = 500;

const readJsonl = (path) =>
  readFileSync(path, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line));

const snapshot = new Map(readJsonl(snapshotPath).map((row) => [row.id, row]));
const changes = readJsonl(candidatePath)
  .filter((row) => row.changed)
  .map((row) => {
    const before = snapshot.get(row.id);
    if (!before) throw new Error(`poem ${row.id} is not in the snapshot`);
    return { id: row.id, old: before.diacritized_content, text: row.text };
  });
console.log(`${changes.length} poems to update${apply ? '' : ' (dry run)'}`);
if (!apply) process.exit(0);

const client = new pg.Client({
  connectionString: process.env.PROD_DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});
await client.connect();
try {
  const ids = changes.map((row) => row.id);
  await client.query('BEGIN');
  await client.query(`CREATE TABLE IF NOT EXISTS ${BACKUP} (
      id integer PRIMARY KEY, diacritized_content text, backed_up_at timestamptz NOT NULL DEFAULT now())`);
  const backup = await client.query(
    `INSERT INTO ${BACKUP} (id, diacritized_content)
       SELECT id, diacritized_content FROM public.poems WHERE id = ANY($1::int[])
     ON CONFLICT (id) DO NOTHING`,
    [ids]
  );
  await client.query('COMMIT');
  const { rows: backed } = await client.query(
    `SELECT count(*)::int AS n FROM ${BACKUP} WHERE id = ANY($1::int[])`,
    [ids]
  );
  console.log(`backup: ${backup.rowCount} new rows, ${backed[0].n}/${ids.length} present`);
  if (backed[0].n !== ids.length) throw new Error('backup incomplete; nothing updated');

  let updated = 0;
  const skipped = [];
  for (let start = 0; start < changes.length; start += BATCH) {
    const batch = changes.slice(start, start + BATCH);
    await client.query('BEGIN');
    const { rows } = await client.query(
      `UPDATE public.poems p SET diacritized_content = c.text
         FROM unnest($1::int[], $2::text[], $3::text[]) AS c(id, old, text)
        WHERE p.id = c.id AND p.diacritized_content IS NOT DISTINCT FROM c.old
        RETURNING p.id`,
      [batch.map((r) => r.id), batch.map((r) => r.old), batch.map((r) => r.text)]
    );
    await client.query('COMMIT');
    const done = new Set(rows.map((r) => r.id));
    for (const row of batch) if (!done.has(row.id)) skipped.push(row.id);
    updated += rows.length;
    console.log(`batch ${start / BATCH + 1}: ${rows.length}/${batch.length}`);
  }
  console.log(`updated ${updated}; skipped (changed since export) ${skipped.length}${skipped.length ? `: ${skipped.join(',')}` : ''}`);

  const { rows: after } = await client.query(
    'SELECT id, diacritized_content FROM public.poems WHERE id = ANY($1::int[])',
    [ids]
  );
  const want = new Map(changes.map((row) => [row.id, row.text]));
  const wrong = after.filter((row) => !skipped.includes(row.id) && row.diacritized_content !== want.get(row.id));
  console.log(`re-read: ${after.length - wrong.length - skipped.length} match, ${wrong.length} differ`);
  if (wrong.length) process.exitCode = 1;
} catch (error) {
  await client.query('ROLLBACK').catch(() => {});
  throw error;
} finally {
  await client.end();
}
