// npm postinstall. Render build only (RENDER=true), or on request (FETCH_ALIGNER_MODEL=1): install the GitHub CLI and
// fetch the word-alignment model. The model fetch never fails the install (it exits 0 and says why); the CLI install does.
import { execFileSync } from 'node:child_process';
import process from 'node:process';

const run = (cmd, args) => execFileSync(cmd, args, { stdio: 'inherit' });

if (process.env.RENDER === 'true') run('bash', ['scripts/install-github-cli.sh']);
if (process.env.RENDER === 'true' || process.env.FETCH_ALIGNER_MODEL === '1')
  run('node', ['pipelines/word_alignment/fetch-aligner-model.mjs']);
