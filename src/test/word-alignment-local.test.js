// In-process FastConformer aligner: the pure parts always run; the model parts run when .cache/aligner exists
// (node scripts/fetch-aligner-model.mjs). CI caches the model and fetches it.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import process from 'node:process';
import { describe, expect, it } from 'vitest';
import {
  alignLocal,
  ctcFirstFrames,
  features,
  LOCAL_VERSION,
  localModelPresent,
  releaseAlignerModel,
} from '../../server/word-alignment-local.js';
import { matchingAlignment, textHash } from '../../server/word-alignment.js';

const fixture = (name) => resolve(process.cwd(), 'src/test/fixtures/alignment', name);
const expected = JSON.parse(readFileSync(fixture('expected.json'), 'utf8'));
const median = (a) => a.toSorted((x, y) => x - y)[Math.floor(a.length / 2)];

describe('front end and CTC (no model)', () => {
  it('produces 80 normalised mel rows at a 10 ms hop', () => {
    const wave = Float32Array.from({ length: 16_000 }, (_, i) => Math.sin(i / 7));
    const { data, frames } = features(wave);
    expect(frames).toBe(101);
    expect(data.length).toBe(80 * 101);
    const row = data.subarray(0, 101);
    expect(row.reduce((a, b) => a + b, 0) / 101).toBeCloseTo(0, 3);
  });

  it('finds the first frame of each token with Viterbi', () => {
    // Frames: blank, a, a, blank, b, blank, b(after a blank, so a repeat of the same token is fine)
    const V = 1025;
    const BLANK = 1024;
    const seq = [BLANK, 3, 3, BLANK, 5, BLANK, 5];
    const data = new Float32Array(seq.length * V).fill(-20);
    seq.forEach((tok, t) => (data[t * V + tok] = -0.01));
    expect(ctcFirstFrames({ data, frames: seq.length, vocab: V }, [3, 5, 5])).toEqual([1, 4, 6]);
  });
});

describe('matchingAlignment', () => {
  it('serves cues from the worker and from the local aligner, and nothing else', () => {
    const lines = ['a b', 'c'];
    const cues = { lineStarts: [0, 1], wordStarts: [[0.1, 0.5], [1]], textHash: textHash(lines) };
    expect(matchingAlignment({ ...cues, version: 'arabic-ctc-v1' }, lines, 2)).not.toBeNull();
    expect(matchingAlignment({ ...cues, version: LOCAL_VERSION }, lines, 2)).not.toBeNull();
    expect(matchingAlignment({ ...cues, version: 'other' }, lines, 2)).toBeNull();
  });
});

describe.skipIf(!localModelPresent())('aligner on recorded takes (model present)', () => {
  for (const id of Object.keys(expected)) {
    it(`${id}: valid cues that match the Python FastConformer run and the stored cues`, async () => {
      const { lines, duration, python, stored } = expected[id];
      const cues = await alignLocal({ audio: readFileSync(fixture(`${id}.m4a`)), lines, duration });
      expect(cues?.version).toBe(LOCAL_VERSION);
      expect(matchingAlignment(cues, lines, duration)).not.toBeNull();
      const got = cues.wordStarts.flat();
      const vsPython = got.map((g, i) => Math.abs(g - python.flat()[i]));
      expect(median(vsPython)).toBeLessThan(0.02);
      expect(vsPython.filter((x) => x <= 0.2).length / vsPython.length).toBeGreaterThan(0.95);
      const vsStored = got.map((g, i) => Math.abs(g - stored.flat()[i])).filter(Number.isFinite);
      expect(median(vsStored)).toBeLessThan(0.12);
      expect(vsStored.filter((x) => x <= 0.2).length / vsStored.length).toBeGreaterThan(0.9);
    }, 60_000);
  }

  it('releases the session so an idle process gives the memory back', async () => {
    await releaseAlignerModel();
  });
});
