#!/usr/bin/env node
// Fetch the FastConformer Quran int8 aligner model for server/word-alignment-local.js.
//
// Files come from a pinned commit of the Hugging Face mirror saif96/itqan-fastconformer-quran-int8, are checked against a
// pinned sha256 and are cached OUTSIDE git in .cache/aligner/ (override with ALIGNER_MODEL_DIR). The model's LICENSE
// (NPL-1.1) is kept next to it: do not delete it, and read the licence note in server/word-alignment-local.js.
//
// - Already present: exit silently. A file is written under a .part name and renamed only after the hash matches,
//   so a file that exists is a complete, verified file.
// - Any failure (offline, bad hash, disk): print one line and exit 0. `npm install` must never fail because of this;
//   without the model, alignment simply stays off (or falls back to the worker, see RECITATION_ALIGNER).
// - Run by `postinstall` on Render (RENDER=true) or when FETCH_ALIGNER_MODEL=1. Run it by hand any time:
//   node pipelines/word_alignment/fetch-aligner-model.mjs
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync } from 'node:fs';
import { mkdir, rename, rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import process from 'node:process';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const REPO = 'saif96/itqan-fastconformer-quran-int8';
const COMMIT = '4cac7a113d87af91ead71065e1daf6c66c4666bd';

export const MODEL_FILES = [
  {
    name: 'model_int8.onnx',
    sha256: '4dc38b314d2f800779970a257e4845731b24cd9248386252b7692b47012a4e7c',
  },
  {
    name: 'tokens.txt',
    sha256: '7e6e2b04eb263747ed13f91c22cdfa948b2bf175b7ed67611a942884535f2787',
  },
  {
    name: 'LICENSE',
    sha256: '8ee6366f4b3ccb70dd2e9265d8a02505b402c088065a72b2251e1b89e8476b34',
  },
];

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const modelDir = () => process.env.ALIGNER_MODEL_DIR || join(root, '.cache', 'aligner');
export const modelPresent = (dir = modelDir()) =>
  MODEL_FILES.every((f) => existsSync(join(dir, f.name)));

const sha256 = async (path) => {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
};

async function download({ name, sha256: expected }, dir) {
  const url = `https://huggingface.co/${REPO}/resolve/${COMMIT}/${name}`;
  const part = join(dir, `${name}.part`);
  try {
    const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(300_000) });
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
    await pipeline(Readable.fromWeb(res.body), createWriteStream(part));
    const got = await sha256(part);
    if (got !== expected) throw new Error(`sha256 mismatch (got ${got.slice(0, 12)}...)`);
    await rename(part, join(dir, name));
  } finally {
    await rm(part, { force: true });
  }
}

export async function fetchAlignerModel(dir = modelDir()) {
  if (modelPresent(dir)) return true;
  await mkdir(dir, { recursive: true });
  for (const file of MODEL_FILES) {
    if (!existsSync(join(dir, file.name))) await download(file, dir);
  }
  return true;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--help')) {
    console.log('Usage: node pipelines/word_alignment/fetch-aligner-model.mjs');
    process.exit(0);
  }
  try {
    if (!modelPresent()) console.log(`aligner model: fetching ${REPO}@${COMMIT.slice(0, 7)} ...`);
    await fetchAlignerModel();
  } catch (error) {
    console.warn(`aligner model: not installed (${error.message}); word alignment stays off.`);
  }
  process.exit(0);
}
