# Batch recitation

Generate and store spoken takes for curated or served poems. The generator uses the server's storage and alignment code. It writes audio objects to the `recitations` bucket and metadata to `poem_audio`. The voice defaults and manual choices are in `recitation-overrides.json`.

```sh
node pipelines/recitation/pregenerate-recitations.mjs --help
```

On a seeded local database, run `node pipelines/recitation/pregenerate-recitations.mjs --set served --limit 2 --dry-run`. The dry run lists planned takes with read-only queries. Real runs need Gemini and Storage configuration. The batch can resume from its checkpoint. The new command also detects an existing checkpoint under the previous `scripts/` path.

An approved production run selects credentials with `--db-env PROD_DATABASE_URL`. See the [batch playbook](../../docs/voice/BATCH-PLAYBOOK.md) and [production-write instructions](../README.md#production-writes) for rollouts, overrides and retry handling. Voice optimizer work can join this directory when its branch lands.
