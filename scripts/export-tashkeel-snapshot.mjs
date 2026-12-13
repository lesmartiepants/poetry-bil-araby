/**
 * Export the served tashkeel corpus as JSONL from a read-only transaction.
 * Usage: node --env-file=/path/to/.env scripts/export-tashkeel-snapshot.mjs > served.jsonl
 * The environment file must provide PROD_DATABASE_URL.
 */
import { once } from 'node:events';
import pg from 'pg';
import { SERVED_SQL } from './pregenerate-recitations.mjs';

const SNAPSHOT_SQL = `
  SELECT p.id, p.content, p.diacritized_content, p.raw_content,
         p.title, p.title_en, po.name AS poet, po.name_en AS poet_en,
         e.slug AS era, m.name AS meter, r.pattern AS rhyme,
         p.source_dataset, p.cached_translation
    FROM (${SERVED_SQL}) AS served
    JOIN public.poems p ON p.id = served.id
    LEFT JOIN public.poets po ON p.poet_id = po.id
    LEFT JOIN public.eras e ON po.era_id = e.id
    LEFT JOIN public.meters m ON p.meter_id = m.id
    LEFT JOIN public.rhymes r ON p.rhyme_id = r.id
    ORDER BY p.id`;

async function readSnapshot(connectionString) {
  const client = new pg.Client({ connectionString, ssl: { rejectUnauthorized: false } });
  try {
    await client.connect();
    await client.query('BEGIN READ ONLY');
    const { rows } = await client.query(SNAPSHOT_SQL);
    await client.query('COMMIT');
    return rows;
  } finally {
    await client.end();
  }
}

async function main() {
  const connectionString = process.env.PROD_DATABASE_URL;
  if (!connectionString) {
    console.error('PROD_DATABASE_URL is required');
    process.exitCode = 1;
    return;
  }

  const rows = await readSnapshot(connectionString);
  for (const row of rows) {
    if (!process.stdout.write(`${JSON.stringify(row)}\n`)) await once(process.stdout, 'drain');
  }
  console.error(`Exported ${rows.length} served poems`);
}

main().catch((error) => {
  // A connection error can contain parts of the connection string.
  const code = /^[A-Z0-9_]+$/.test(error.code ?? '') ? ` (${error.code})` : '';
  console.error(`Could not export the served snapshot${code}`);
  process.exitCode = 1;
});
