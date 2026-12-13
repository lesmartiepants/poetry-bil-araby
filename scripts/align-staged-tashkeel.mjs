/** Align staged replacement audio locally, without reading or changing production. */
import { createHash, randomUUID } from 'node:crypto';
import { readdir, readFile, rename, writeFile } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { alignLocal, localModelPresent } from '../server/word-alignment-local.js';
import { textHash, validCues } from '../server/word-alignment-cues.js';

const pairFile = /^([1-9]\d*)-(Orus|Sulafat)\.json$/;
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

async function alignPair(directory, entry) {
  const [, id, voice] = pairFile.exec(entry);
  const pair = JSON.parse(await readFile(resolve(directory, entry), 'utf8'));
  if (
    pair.poemId !== Number(id) ||
    pair.voice !== voice ||
    !Array.isArray(pair.lines) ||
    !pair.lines.length ||
    pair.lines.some((line) => typeof line !== 'string' || !line.trim()) ||
    pair.textHash !== textHash(pair.lines) ||
    !Number.isFinite(pair.duration) ||
    pair.duration <= 0 ||
    !/^[0-9a-f]{64}$/.test(pair.audioHash) ||
    pair.file !== `${id}-${voice}-${pair.audioHash}.m4a` ||
    basename(pair.file) !== pair.file
  ) {
    throw new Error('Invalid staged manifest');
  }
  const audio = await readFile(resolve(directory, pair.file));
  if (sha256(audio) !== pair.audioHash)
    throw new Error('Delivery file hash does not match manifest');

  // Align against display fragments, including a word that crosses a
  // hemistich boundary. The recording itself can speak those fragments as one word.
  const cues = await alignLocal({ audio, lines: pair.lines, duration: pair.duration });
  if (
    !validCues(cues, pair.lines, pair.duration + 0.05) ||
    cues.textHash !== pair.textHash ||
    cues.wordStarts.flat().includes(null)
  ) {
    throw new Error('Recording does not have complete matching word cues');
  }
  const output = resolve(directory, `${id}-${voice}.cues.json`);
  const temporary = output + '.' + randomUUID() + '.tmp';
  await writeFile(
    temporary,
    JSON.stringify({ poemId: Number(id), voice, audioHash: pair.audioHash, cues }, null, 2) + '\n',
    {
      flag: 'wx',
    }
  );
  await rename(temporary, output);
}

async function main() {
  if (process.argv.length !== 3) throw new Error('Usage: align-staged-tashkeel.mjs STAGE_DIR');
  if (!localModelPresent()) throw new Error('The pinned FastConformer model is not installed');
  const directory = resolve(process.argv[2]);
  const entries = (await readdir(directory)).filter((name) => pairFile.test(name)).sort();
  if (!entries.length) throw new Error('No staged recitation manifests found');
  let complete = 0;
  for (const entry of entries) {
    try {
      await alignPair(directory, entry);
      complete += 1;
      console.log(`Aligned ${entry}`);
    } catch (error) {
      console.error(`${entry}: ${error.message}`);
      process.exitCode = 1;
    }
  }
  console.log(`${complete}/${entries.length} recordings have complete cues`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
