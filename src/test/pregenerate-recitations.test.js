// The pre-generation script's pure parts: plan, take choice, overrides and batch parsing. No network, no database.
import { describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  MANUAL_MODEL,
  buildPlan,
  chooseTake,
  chunkPairs,
  inlinedOf,
  loadOverrides,
} from '../../scripts/pregenerate-recitations.mjs';
import { preferredVoice } from '../../server/redesign2.js';
import { TTS_MODEL } from '../../server/recitation.js';

const line = 'ا'.repeat(52); // ~10 s at 5.2 letters a second
const take = (seconds, problem = null) => ({
  pcm: Buffer.alloc(Math.round(seconds * 24000) * 2),
  problem,
});

describe('pregenerate-recitations', () => {
  it('plans Orus x2 and Sulafat x1, skipping stored 3.8 rows and replacing old-model rows', () => {
    const poems = [
      { id: 1, lines: [line] },
      { id: 2, lines: [line] },
    ];
    const stored = new Map([
      ['1:Orus', TTS_MODEL],
      ['2:Orus', 'gemini-2.5-flash-preview-tts'],
    ]);
    const plan = buildPlan({ poems, voices: ['Orus', 'Sulafat'], stored, overrides: new Map() });
    expect(plan.map((p) => `${p.poem.id}:${p.voice}:${p.action}${p.takes ?? ''}`)).toEqual([
      '1:Orus:skip',
      '1:Sulafat:generate1',
      '2:Orus:generate2',
      '2:Sulafat:generate1',
    ]);
    const keep = buildPlan({
      poems,
      voices: ['Orus'],
      stored,
      overrides: new Map(),
      keepOld: true,
    });
    expect(keep.every((p) => p.action === 'skip')).toBe(true);
    const manual = buildPlan({
      poems: [poems[0]],
      voices: ['Orus'],
      stored: new Map([['1:Orus', MANUAL_MODEL]]),
      overrides: new Map(),
    });
    expect(manual[0].action).toBe('skip');
  });
  it('uses an override file instead of generating', () => {
    const plan = buildPlan({
      poems: [{ id: 5, lines: [line] }],
      voices: ['Orus'],
      stored: new Map(),
      overrides: new Map([['5:Orus', '/x.m4a']]),
    });
    expect(plan[0]).toMatchObject({ action: 'override', file: '/x.m4a' });
  });
  it('keeps the shorter take that passes the gates', () => {
    expect(chooseTake([line], [take(11), take(9)]).pcm.length).toBe(take(9).pcm.length);
    expect(chooseTake([line], [take(11), take(3)]).pcm.length).toBe(take(11).pcm.length); // the short one is cut off
    expect(chooseTake([line], [take(9, 'refusal'), take(30)])).toBeNull();
    expect(chooseTake([line], [take(10, 'cutoff')])).toBeNull();
  });
  it('reads overrides, ignores undecided TODO entries, resolves paths beside the file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ov-'));
    const f = join(dir, 'o.json');
    writeFileSync(
      f,
      JSON.stringify({
        overrides: [
          { poemId: 85954, voice: 'Orus', file: null },
          { poemId: 7, voice: 'Sulafat', file: 'a.m4a' },
        ],
      })
    );
    expect([...loadOverrides(f)]).toEqual([['7:Sulafat', join(dir, 'a.m4a')]]);
    expect(loadOverrides(join(dir, 'missing.json')).size).toBe(0);
  });
  it('finds the inlined batch responses wherever the operation puts them', () => {
    const items = [{ metadata: { key: 'k' } }];
    expect(inlinedOf({ response: { inlinedResponses: { inlinedResponses: items } } })).toBe(items);
    expect(inlinedOf({ dest: { inlinedResponses: items } })).toBe(items);
    expect(inlinedOf({})).toEqual([]);
  });
  it('stores the 85954 picks under their real voices and does not generate Orus for it', () => {
    const plan = buildPlan({
      poems: [{ id: 85954, lines: [line] }],
      voices: ['Orus', 'Sulafat'],
      stored: new Map(),
      overrides: new Map([
        ['85954:Iapetus', '/i.wav'],
        ['85954:Sulafat', '/s.wav'],
      ]),
    });
    expect(plan.map((p) => `${p.voice}:${p.action}`)).toEqual([
      'Orus:skip',
      'Sulafat:override',
      'Iapetus:override',
    ]);
  });
  it('serves the Iapetus recording of 85954 to a reader on Orus', () => {
    expect(preferredVoice(85954, 'Orus')).toBe('Iapetus');
    expect(preferredVoice(85954, 'Sulafat')).toBe('Sulafat');
    expect(preferredVoice(1, 'Orus')).toBe('Orus');
  });
});

describe('chunkPairs', () => {
  it('splits pairs into jobs of about the batch size and keeps a pair together', () => {
    const pairs = [2, 1, 2, 1, 2].map((takes, id) => ({ poem: { id }, takes }));
    const chunks = chunkPairs(pairs, 3);
    expect(chunks.map((c) => c.reduce((n, p) => n + p.takes, 0))).toEqual([3, 3, 2]);
    expect(chunks.flat()).toHaveLength(5);
  });
});
