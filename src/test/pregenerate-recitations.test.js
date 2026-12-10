// The pre-generation script's pure parts: plan, take choice, overrides and batch parsing. No network, no database.
import { describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  MANUAL_MODEL,
  batchRequests,
  buildPlan,
  buildStagePlan,
  chooseTake,
  chunkPairs,
  inlinedOf,
  loadOverrides,
  stageOptions,
  validateStagedBatch,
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

describe('targeted staging', () => {
  const args = ['--ids-file', 'changed.txt', '--replace', '--candidate-file', 'merged.jsonl'];
  const ids = [5499, 85954, 3, 4];
  const lines = ['فِي حَوْمَةِ الْـ', 'ـمَوْتِ مَكَانًا'];
  const speechLines = ['فِي حَوْمَةِ الْمَوْتِ مَكَانًا'];
  const inputs = {
    ids,
    candidates: new Map(ids.map((id) => [id, { lines, speech_lines: speechLines }])),
    servedIds: new Set(ids),
    stored: new Map([
      ['5499:Orus', TTS_MODEL],
      ['3:Enceladus', MANUAL_MODEL],
    ]),
    overrides: new Map([['4:Sulafat', '/pick.m4a']]),
  };

  it('requires local staging and candidates for any targeted replace flags', () => {
    expect(stageOptions(['--set', 'served'])).toBeNull();
    expect(() => stageOptions(args)).toThrow('--stage-dir');
    expect(() => stageOptions([...args, '--stage-dir'])).toThrow('requires a value');
    expect(() => stageOptions([...args, '--stage-dir', 'takes', '--set', 'curated'])).toThrow(
      '--set served'
    );
    expect(() => stageOptions([...args, '--stage-dir', 'takes', '--voices', 'Orus'])).toThrow(
      '--voices'
    );
    expect(stageOptions([...args, '--stage-dir', 'takes'])).toMatchObject({
      idsFile: 'changed.txt',
      candidateFile: 'merged.jsonl',
    });
  });

  it('stages both voices from the candidate and skips entire poems with any manual override', () => {
    const plan = buildStagePlan(inputs);
    const selected = plan.filter(({ action }) => action === 'generate');
    expect(selected.map(({ poem, voice, takes }) => [poem.id, voice, takes])).toEqual([
      [5499, 'Orus', 2],
      [5499, 'Sulafat', 1],
    ]);
    expect(selected[0].poem).toEqual({ id: 5499, lines, speechLines });
    expect(plan.filter(({ action }) => action === 'skip').map(({ poem }) => poem.id)).toEqual([
      85954, 85954, 3, 3, 4, 4,
    ]);
  });

  it('rejects unserved IDs, missing candidates, and speech text that changes letters or vowels', () => {
    expect(() => buildStagePlan({ ...inputs, ids: [99] })).toThrow('outside the served set');
    expect(() => buildStagePlan({ ...inputs, candidates: new Map() })).toThrow('candidate lines');
    expect(() =>
      buildStagePlan({
        ...inputs,
        candidates: new Map([[5499, { lines, speech_lines: ['الموت'] }]]),
      })
    ).toThrow('differ from the candidate text');
  });

  it('binds resumed takes to the full request and rejects legacy state', () => {
    const pairs = buildStagePlan(inputs).filter(({ action }) => action === 'generate');
    const requests = batchRequests(pairs, true);
    const state = {
      name: 'batches/working',
      label: 's0-r1-c1-123',
      format: 1,
      keys: requests.map(({ key }) => key),
    };
    expect(requests).toHaveLength(3);
    expect(requests[0]).toMatchObject({ lines: speechLines, voice: 'Orus' });
    expect(new Set(state.keys).size).toBe(3);
    expect(() => validateStagedBatch(state, [...requests].reverse())).not.toThrow();
    expect(() => validateStagedBatch({ ...state, format: undefined }, requests)).toThrow(
      'does not match'
    );
    const differentText = batchRequests(
      pairs.map((pair) => ({ ...pair, poem: { ...pair.poem, speechLines: ['ا'] } })),
      true
    );
    expect(() => validateStagedBatch(state, differentText)).toThrow('does not match');
  });
});
