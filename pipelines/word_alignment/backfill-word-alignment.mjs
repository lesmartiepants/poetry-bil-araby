#!/usr/bin/env node
// One-shot word-alignment backfill: the same sweep the API runs in the background, from the command line.
// Rows with no word_alignment (or, with the local model, another version) are aligned one at a time, curated poems first
// (featured_poems and published collection_poems). Each write touches ONLY word_alignment, WHERE poem_id, voice AND path.
//
//   set -a; . /path/to/.env; set +a
//   node pipelines/word_alignment/backfill-word-alignment.mjs --dry-run            # list what would be aligned
//   node pipelines/word_alignment/backfill-word-alignment.mjs --limit 20           # align up to 20 rows
//   options: --db-env NAME (default DATABASE_URL)  --pause-ms N (default 2000)  --shard K/N
// Needs SUPABASE_PROJECT_URL (public Storage reads), the aligner model (pipelines/word_alignment/fetch-aligner-model.mjs) or GEMINI_API_KEY,
// and RECITATION_ALIGNER unset or local|gemini. Do not point it at production without the owner's say-so.
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { createAlignmentQueue, sweepAlignments } from '../../server/alignment-queue.js';
import { splitLines, supabaseRecitations } from '../../server/redesign2.js';
import { alignerMode, alignRecitation } from '../../server/word-alignment.js';

export async function main(argv) {
  if (argv.includes('--help')) {
    console.log('Usage: node pipelines/word_alignment/backfill-word-alignment.mjs [--dry-run] [--limit N] [--db-env NAME] [--shard K/N]');
    return;
  }
  const opt = (n, d) => (argv.includes(`--${n}`) ? argv[argv.indexOf(`--${n}`) + 1] : d);
  const dryRun = argv.includes('--dry-run');
  const limit = Number(opt('limit', 0)) || (dryRun ? 1000 : 10);
  const dbUrl = process.env[opt('db-env', 'DATABASE_URL')];
  if (!dbUrl) throw new Error('DATABASE_URL is not set (source your .env: set -a; . .env; set +a)');
  const root = process.env.SUPABASE_PROJECT_URL;
  if (!root) throw new Error('SUPABASE_PROJECT_URL is not set');
  const mode = alignerMode();
  if (!['local', 'gemini'].includes(mode))
    throw new Error(`aligner mode is "${mode}"; nothing to do`);
  const local = /localhost|127\.0\.0\.1/.test(dbUrl);
  const pool = new pg.Pool({
    connectionString: dbUrl,
    ssl: local ? false : { rejectUnauthorized: false },
    max: 2,
  });
  try {
    const { rows } = await pool.query(
      "SELECT 1 FROM information_schema.columns WHERE table_name = 'poems' AND column_name = 'diacritized_content'"
    );
    const contentExpr = () =>
      rows.length ? 'COALESCE(p.diacritized_content, p.content)' : 'p.content';
    const store = supabaseRecitations(pool, { url: root, key: 'unused' });
    const log = {
      info: (l, m) => console.log(`[${l}] ${m}`),
      error: (l, m) => console.error(`[${l}] ${m}`),
    };
    const queue = createAlignmentQueue({
      align: (job) => alignRecitation({ ...job, log }),
      write: (id, voice, path, cues) => store.setAlignment(id, voice, path, cues),
      log,
    });
    const done = await sweepAlignments({
      pool,
      contentExpr,
      splitLines,
      queue,
      log,
      limit,
      dryRun,
      shard: opt('shard', '0/1').split('/').map(Number),
      pauseMs: Number(opt('pause-ms', 2000)),
    });
    for (const r of done)
      console.log(
        `${r.curated ? 'curated' : 'other  '} ${r.poemId}:${r.voice} ${r.result ?? (dryRun ? 'would align' : '')}`
      );
    console.log(`${dryRun ? 'would align' : 'processed'} ${done.length} row(s), mode ${mode}`);
  } finally {
    await pool.end();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(
    () => process.exit(0),
    (error) => {
      console.error(error.message);
      process.exit(1);
    }
  );
}
