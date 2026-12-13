import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { makeReviewServer } from '../serve-tashkeel-review.mjs';
import { textHash } from '../../server/word-alignment-cues.js';

function fixture() {
  const directory = mkdtempSync(join(tmpdir(), 'tashkeel-review-test-'));
  const manifestPath = join(directory, 'manifest.json');
  const resultsPath = join(directory, 'votes.json');
  const audioPath = join(directory, 'audio.json');
  const text = ['فِي حَوْمَةِ الْـ', 'ـمَوْتِ مَكَانًا'];
  const audio = Buffer.from('local route fixture');
  const audioHash = createHash('sha256').update(audio).digest('hex');
  writeFileSync(join(directory, 'recitation.m4a'), audio);
  const wordStarts = [
    [0, 0.1, 0.2],
    [0.3, 0.4],
  ];
  const cues = { textHash: textHash(text), lineStarts: [0, 0.3], wordStarts };
  writeFileSync(join(directory, 'cues.json'), JSON.stringify({ audioHash, cues }));
  const take = { label: 'Fixture', lines: text };
  const item = { key: 'target', group: 'targeted', variants: { A: take, B: take } };
  writeFileSync(
    manifestPath,
    JSON.stringify({ review: { items: [item, { ...item, key: 'blind', group: 'random' }] } })
  );
  const media = { file: 'recitation.m4a', cues: 'cues.json', duration: 1 };
  const files = { target: { A: media }, blind: { A: media, B: media } };
  writeFileSync(audioPath, JSON.stringify(files));
  return { manifestPath, resultsPath, audioPath, files, wordStarts };
}

test('review exposes verified cues for a targeted recording and keeps blind sides neutral', async () => {
  const config = fixture();
  const server = makeReviewServer(config);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/review.json`);
    const { items } = await response.json();
    assert.deepEqual(items[0].variants[0].wordStarts, config.wordStarts);
    assert.equal(items[0].variants[1].wordStarts, undefined);
    assert(items[1].variants.every((variant) => variant.audio && !variant.wordStarts));
  } finally {
    server.close();
  }
});

test('stale playback cue metadata cannot be served', () => {
  const config = fixture();
  config.files.target.A.duration = 0.1;
  writeFileSync(config.audioPath, JSON.stringify(config.files));
  assert.throws(() => makeReviewServer(config), /Playback cues do not match/);
});
