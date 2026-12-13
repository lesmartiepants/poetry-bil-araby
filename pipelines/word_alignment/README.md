# Word-alignment backfill

Align word cues for existing recitation audio. Backfill mutates only `poem_audio.word_alignment`, guarded by poem, voice, and audio path. Diagnostic jobs compare aligners and write local results. The live queue and CTC server worker are in [server](../../server/).

```sh
node pipelines/word_alignment/backfill-word-alignment.mjs --help
node pipelines/word_alignment/fetch-aligner-model.mjs --help
node pipelines/word_alignment/align-parity.mjs --help
node pipelines/word_alignment/align-long.mjs --help
```

With a seeded local database, use `RECITATION_ALIGNER=local SUPABASE_PROJECT_URL=http://127.0.0.1:54321 node pipelines/word_alignment/backfill-word-alignment.mjs --dry-run --limit 2`. Dry run reads the queue without downloading audio or running a model. To exercise real offline alignment, install the pinned model with `fetch-aligner-model.mjs`, supply local audio and use the diagnostic commands. The installer still uses the repository's configured model cache.

For approved production backfills, use `--db-env PROD_DATABASE_URL`, start with a limited set, and follow the [production-write instructions](../README.md#production-writes).
