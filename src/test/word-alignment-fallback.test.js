// Gemini 3.5 Transcribe as the fallback aligner (mocked responses) and the background sweep.
import { Buffer } from 'node:buffer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAlignmentQueue, sweepAlignments } from '../../server/alignment-queue.js';
import {
  cuesFromResponse,
  GEMINI_VERSION,
  mapWords,
  normalise,
} from '../../server/word-alignment-gemini.js';
import { alignerMode, alignRecitation, matchingAlignment } from '../../server/word-alignment.js';

const lines = ['جَلَا الْمِرْآةَ صَيْقَلُهَا', 'تَوَلَّى اللَّهُ جَلَوْتَهُ'];
// Gemini: no tashkeel, 100 ms grid (two words tie at 0.4), one merged word ("المرء" for "المِرْآةَ").
const response = (words) => ({
  steps: [
    {
      content: [
        {
          annotations: words.map(([text, t]) => ({
            type: 'word_info',
            text,
            start_offset: `${t.toFixed(3)}s`,
            end_offset: `${(t + 0.2).toFixed(3)}s`,
          })),
        },
      ],
    },
  ],
});
const heard = response([
  ['جلا', 0.1],
  ['المرء', 0.4],
  ['صيقلها', 0.4],
  ['توفى', 2.0],
  ['الله', 2.3],
  ['جلوته', 2.7],
]);

describe('Gemini cue mapping', () => {
  it('folds letters and drops tashkeel', () => {
    expect(normalise('الْمِرْآةَ')).toBe('المراه');
    expect(normalise('أَنَّ،')).toBe('ان');
  });

  it('maps words onto ours, adds 50 ms, and forces strictly increasing starts', () => {
    const cues = cuesFromResponse(heard, lines, 4);
    expect(cues.version).toBe(GEMINI_VERSION);
    expect(cues.wordStarts[0]).toEqual([0.15, 0.45, 0.451]); // the 0.4 tie is nudged apart
    expect(cues.lineStarts).toEqual([0, 2.05]);
    expect(matchingAlignment(cues, lines, 4)).not.toBeNull();
  });

  // Eight verses; Gemini hears every word except those of `skip` (verse k starts at 2k s, words at +0.1/+0.5/+0.9).
  const long = Array.from({ length: 8 }, (_, k) => lines[k % 2]);
  const hearAllBut = (skip) =>
    response(
      long.flatMap((line, k) =>
        skip.includes(k) ? [] : line.split(' ').map((w, j) => [normalise(w), 2 * k + 0.1 + 0.4 * j])
      )
    );

  it('places a verse Gemini did not hear between its neighbours, leaving its words null', () => {
    const cues = cuesFromResponse(hearAllBut([3]), long, 16);
    expect(cues).not.toBeNull();
    expect(cues.wordStarts[3]).toEqual([null, null, null]);
    const lastBefore = cues.wordStarts[2].at(-1);
    expect(cues.lineStarts[3]).toBeGreaterThan(lastBefore);
    expect(cues.lineStarts[3]).toBeLessThan(cues.lineStarts[4]);
    expect(cues.lineStarts[4]).toBe(8.15);
    expect(matchingAlignment(cues, long, 16)).not.toBeNull();
  });

  it('places a trailing unheard verse before the end of the take', () => {
    const cues = cuesFromResponse(hearAllBut([7]), long, 16);
    expect(cues.wordStarts[7]).toEqual([null, null, null]);
    expect(cues.lineStarts[7]).toBeGreaterThan(cues.wordStarts[6].at(-1));
    expect(cues.lineStarts[7]).toBeLessThan(16);
  });

  it('rejects an answer that covers under 85% of the words', () => {
    const sparse = response([
      ['جلا', 0.1],
      ['الله', 2.3],
    ]);
    expect(mapWords(lines.join(' ').split(' '), [{ text: 'جلا', start: 0.1 }])).toHaveLength(6);
    expect(cuesFromResponse(sparse, lines, 4)).toBeNull();
  });
});

describe('RECITATION_ALIGNER', () => {
  beforeEach(() => {
    vi.stubEnv('TTS_FAKE', '0');
    vi.stubEnv('GEMINI_API_KEY', 'test-key');
    vi.stubEnv('ALIGNER_MODEL_DIR', '/nonexistent/aligner');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
  const job = (extra = {}) => ({ audio: Buffer.from('m4a-bytes'), lines, duration: 4, ...extra });

  it('picks local, worker or off by default and honours the switch', () => {
    vi.stubEnv('RECITATION_ALIGNER', '');
    vi.stubEnv('RECITATION_ALIGNER_URL', '');
    expect(alignerMode()).toBe('off');
    vi.stubEnv('RECITATION_ALIGNER_URL', 'http://w');
    expect(alignerMode()).toBe('worker');
    vi.stubEnv('RECITATION_ALIGNER', 'local');
    expect(alignerMode()).toBe('local');
    vi.stubEnv('RECITATION_ALIGNER', 'gemini');
    expect(alignerMode()).toBe('gemini');
    vi.stubEnv('RECITATION_ALIGNER', 'off');
    expect(alignerMode()).toBe('off');
  });

  it('local without its model falls back to one Gemini call with the stored m4a inline', async () => {
    vi.stubEnv('RECITATION_ALIGNER', 'local');
    const fetchMock = vi.fn(async () => Response.json(heard));
    vi.stubGlobal('fetch', fetchMock);
    const cues = await alignRecitation(job());
    expect(cues.version).toBe(GEMINI_VERSION);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/interactions');
    expect(init.headers['x-goog-api-key']).toBe('test-key');
    const body = JSON.parse(init.body);
    expect(body.model).toBe('models/gemini-3.5-transcribe');
    expect(body.input[0]).toMatchObject({ type: 'audio', mime_type: 'audio/m4a' });
    expect(Buffer.from(body.input[0].data, 'base64').toString()).toBe('m4a-bytes');
    expect(body.generation_config.transcription_config.mode.timestamp_granularities).toEqual([
      'word',
    ]);
  });

  it('spends no call when the daily budget is gone, and none when the key is missing', async () => {
    vi.stubEnv('RECITATION_ALIGNER', 'local');
    const fetchMock = vi.fn(async () => Response.json(heard));
    vi.stubGlobal('fetch', fetchMock);
    expect(await alignRecitation(job({ canCall: () => false }))).toBeNull();
    vi.stubEnv('GEMINI_API_KEY', '');
    expect(await alignRecitation(job())).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('off aligns nothing', async () => {
    vi.stubEnv('RECITATION_ALIGNER', 'off');
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    expect(await alignRecitation(job())).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('sweep and queue', () => {
  afterEach(() => vi.unstubAllEnvs());
  const row = (poem_id, curated) => ({
    poem_id,
    voice: 'Orus',
    path: `${poem_id}/Orus/x.m4a`,
    duration: '4',
    arabic: lines.join(' * '),
    curated,
  });

  it('asks for curated poems first, one at a time, and writes only the matching take', async () => {
    vi.stubEnv('TTS_FAKE', '0');
    vi.stubEnv('RECITATION_ALIGNER', 'gemini');
    const pool = { query: vi.fn(async () => ({ rows: [row(1, true), row(2, false)] })) };
    const order = [];
    const align = vi.fn(async ({ poemId, lines: l }) => {
      order.push(poemId);
      return { ...cuesFromResponse(heard, l, 4) };
    });
    const write = vi.fn(async () => 1);
    const queue = createAlignmentQueue({ align, write });
    const splitLines = (s) => s.split(' * ');
    const done = await sweepAlignments({
      pool,
      contentExpr: () => 'p.content',
      splitLines,
      queue,
      pauseMs: 0,
      fetchAudio: async () => Buffer.from('a'),
    });
    expect(pool.query.mock.calls[0][0]).toMatch(/ORDER BY curated DESC/);
    expect(pool.query.mock.calls[0][0]).toMatch(
      /featured_poems[\s\S]*collection_poems[\s\S]*c\.published/
    );
    expect(done.map((d) => d.result)).toEqual(['written', 'written']);
    expect(order).toEqual([1, 2]);
    expect(write.mock.calls.map((c) => c.slice(0, 3))).toEqual([
      [1, 'Orus', '1/Orus/x.m4a'],
      [2, 'Orus', '2/Orus/x.m4a'],
    ]);
  });

  it('keeps Gemini cues on a take too long to align locally, instead of asking Gemini again', async () => {
    vi.stubEnv('TTS_FAKE', '0');
    vi.stubEnv('RECITATION_ALIGNER', 'gemini');
    const long = { ...row(3, true), duration: '900', version: GEMINI_VERSION };
    const pool = { query: vi.fn(async () => ({ rows: [long] })) };
    const fetchAudio = vi.fn();
    const failed = new Set();
    const done = await sweepAlignments({
      pool,
      contentExpr: () => 'p.content',
      splitLines: (s) => s.split(' * '),
      queue: null,
      pauseMs: 0,
      fetchAudio,
      failed,
    });
    expect(done.map((d) => d.result)).toEqual(['kept']);
    expect(fetchAudio).not.toHaveBeenCalled();
    expect(failed.has(long.path)).toBe(true);
  });

  it('dry run lists rows without fetching or aligning, and off sweeps nothing', async () => {
    vi.stubEnv('TTS_FAKE', '0');
    vi.stubEnv('RECITATION_ALIGNER', 'gemini');
    const pool = { query: vi.fn(async () => ({ rows: [row(1, true)] })) };
    const fetchAudio = vi.fn();
    const args = {
      pool,
      contentExpr: () => 'p.content',
      splitLines: () => lines,
      queue: null,
      fetchAudio,
    };
    expect(await sweepAlignments({ ...args, dryRun: true })).toHaveLength(1);
    expect(fetchAudio).not.toHaveBeenCalled();
    vi.stubEnv('RECITATION_ALIGNER', 'off');
    expect(await sweepAlignments(args)).toEqual([]);
  });
});
