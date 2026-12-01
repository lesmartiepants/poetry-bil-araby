// ReDesign2 V7: recitation from GET /api/v2/poems/:id/recitation(.wav), driven through the real
// route handlers with an in-memory pool and a stubbed generator. No Gemini key is ever used.
import { createHash } from 'node:crypto';
import { textHash } from '../../server/word-alignment.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  parseTtsResponse,
  pcmToM4a,
  rawPcm,
  takeProblem,
  ttsBody,
} from '../../server/recitation.js';
import { RECITATION_PERSONA } from '../../server/persona.js';
import {
  expectedSeconds,
  geminiTts,
  TTS_NEGATIVE_TTL_MS,
  lineStartsFor,
  pcmToWav,
  plausibleDuration,
  registerRedesign2,
  supabaseRecitations,
} from '../../server/redesign2.js';

function harness({
  tts,
  putUrl,
  align,
  log = { error: () => {}, info: () => {} },
  poems = { 7: 'سطر أول * سطر ثان * سطر ثالث' },
  excerpts = [],
} = {}) {
  const routes = {};
  const app = { get: (path, fn) => (routes[path] = fn) };
  const pool = {
    query: async (sql, args = []) => {
      if (sql.includes('width_bucket')) return { rows: [] };
      if (sql.includes('WHERE p.id = $1')) {
        const excluded = excerpts.includes(args[0]) && sql.includes('p.full_poem_id IS NULL');
        return { rows: poems[args[0]] && !excluded ? [{ arabic: poems[args[0]] }] : [] };
      }
      throw new Error(`unexpected query: ${sql.slice(0, 80)}`);
    },
  };
  const mem = new Map();
  const written = [];
  const recitations = {
    get: async (id, voice) =>
      mem.get(`${id}:${voice}`) && { url: null, ...mem.get(`${id}:${voice}`) },
    put: async (id, voice, row) => {
      mem.set(`${id}:${voice}`, { ...row }); // a copy, like a database row
      return putUrl ? { ...row, url: putUrl } : undefined;
    },
    setAlignment: async (id, voice, path, alignment) => {
      written.push({ id, voice, path, alignment });
      mem.get(`${id}:${voice}`).alignment = alignment;
      return 1;
    },
    read: async (id, voice) => mem.get(`${id}:${voice}`)?.audio ?? null,
  };
  const { alignQueue } = registerRedesign2(app, {
    recitations,
    pool,
    log,
    contentExpr: () => 'p.content',
    servingFilters: () => '',
    tts,
    align,
  });
  const call = async (route, id, query = {}, ip = '1.1.1.1') => {
    const out = { status: 200, headers: {} };
    const res = {
      status: (s) => ((out.status = s), res),
      json: (b) => (out.body = b),
      set: (h) => Object.assign(out.headers, h),
      send: (b) => (out.sent = b),
    };
    await routes[route]({ params: { id: String(id) }, query, ip }, res);
    return out;
  };
  return {
    audio: mem,
    written,
    aligned: () => alignQueue.idle(),
    recitation: (id, q, ip) => call('/api/v2/poems/:id/recitation', id, q, ip),
    wav: (id, q) => call('/api/v2/poems/:id/recitation.m4a', id, q),
  };
}

const pcmOf = (seconds) => Buffer.alloc(Math.round(24000 * seconds) * 2);
// A take of the length the text calls for, so it passes the length check.
const stub = () =>
  vi.fn(async ({ lines }) => ({ pcm: pcmOf(expectedSeconds(lines)), model: 'stub' }));

describe('recitation', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('generates once per poem and voice, then serves the stored audio', async () => {
    const tts = stub();
    const h = harness({ tts });
    const first = await h.recitation(7, { voice: 'Orus' });
    expect(first.body).toMatchObject({
      url: '/api/v2/poems/7/recitation.m4a?voice=Orus',
    });
    expect(first.body.duration).toBeCloseTo(expectedSeconds(['سطر أول', 'سطر ثان', 'سطر ثالث']), 1);
    expect(first.body.lineStarts).toHaveLength(3);
    expect(first.body.lineStarts[0]).toBe(0);
    const again = await h.recitation(7, { voice: 'Orus' });
    expect(again.body.cached).toBe(true);
    expect(tts).toHaveBeenCalledTimes(1);
    await h.recitation(7, { voice: 'Iapetus' });
    expect(tts).toHaveBeenCalledTimes(2); // another voice is another recitation
    const wav = await h.wav(7, { voice: 'Orus' });
    expect(wav.headers['Content-Type']).toBe('audio/mp4');
    expect(wav.sent.subarray(4, 8).toString()).toBe('ftyp'); // an m4a, not a WAV
  });

  it('retries once when the first take is far too long, and stores the good one', async () => {
    const tts = vi
      .fn()
      .mockImplementationOnce(async ({ lines }) => ({
        pcm: pcmOf(expectedSeconds(lines) * 5),
        model: 'stub',
      }))
      .mockImplementationOnce(async ({ lines }) => ({
        pcm: pcmOf(expectedSeconds(lines)),
        model: 'stub',
      }));
    const info = vi.fn();
    const h = harness({ tts, log: { error: vi.fn(), info } });
    const r = await h.recitation(7, { voice: 'Orus' });
    expect(r.status).toBe(200);
    expect(tts).toHaveBeenCalledTimes(2);
    expect(r.body.duration).toBeCloseTo(expectedSeconds(['سطر أول', 'سطر ثان', 'سطر ثالث']), 1);
    expect(h.audio.size).toBe(1);
  });

  it('logs both takes, answers 503 and stores nothing when the retry is still off', async () => {
    const tts = vi.fn(async ({ lines }) => ({
      pcm: pcmOf(expectedSeconds(lines) * 5),
      model: 'stub',
    }));
    const error = vi.fn();
    const h = harness({ tts, log: { error, info: vi.fn() } });
    const r = await h.recitation(7, { voice: 'Orus' });
    expect(r.status).toBe(503);
    expect(r.body).toEqual({ error: 'Recitation unavailable' });
    expect(tts).toHaveBeenCalledTimes(2);
    expect(error.mock.calls.filter(([, m]) => /take [12]/.test(m))).toHaveLength(2);
    expect(h.audio.size).toBe(0);
  });

  const tooLong = () =>
    vi.fn(async ({ lines }) => ({ pcm: pcmOf(expectedSeconds(lines) * 5), model: 'stub' }));

  it('does not retry when the visitor has no budget left, and counts both takes', async () => {
    vi.stubEnv('TTS_PER_IP_HOUR', '1');
    const tts = tooLong();
    const h = harness({ tts });
    const r = await h.recitation(7, { voice: 'Orus' }, '5.5.5.5');
    expect(r.status).toBe(503);
    expect(tts).toHaveBeenCalledTimes(1); // the first take used the only call; no second Gemini call
  });

  it('counts the retry against the daily cap too', async () => {
    vi.stubEnv('TTS_DAILY_CAP', '2');
    const tts = tooLong();
    const poems = { 7: 'سطر أول * سطر ثان', 8: 'سطر أول * سطر ثان' };
    const h = harness({ tts, poems });
    expect((await h.recitation(7, { voice: 'Orus' }, 'a')).status).toBe(503); // two takes: the cap is spent
    expect(tts).toHaveBeenCalledTimes(2);
    expect((await h.recitation(8, { voice: 'Orus' }, 'b')).status).toBe(429);
    expect(tts).toHaveBeenCalledTimes(2);
  });

  it('remembers a refused poem and voice for a while: no third call inside the TTL, generation again after it', async () => {
    vi.useFakeTimers();
    try {
      const tts = tooLong();
      const h = harness({ tts });
      expect((await h.recitation(7, { voice: 'Orus' }, 'a')).status).toBe(503);
      expect(tts).toHaveBeenCalledTimes(2);
      vi.advanceTimersByTime(TTS_NEGATIVE_TTL_MS - 1000);
      expect((await h.recitation(7, { voice: 'Orus' }, 'b')).status).toBe(503);
      expect(tts).toHaveBeenCalledTimes(2); // answered from memory, Gemini not called
      expect((await h.recitation(7, { voice: 'Iapetus' }, 'b')).status).toBe(503); // another voice is its own pair
      expect(tts).toHaveBeenCalledTimes(4);
      vi.advanceTimersByTime(2000);
      tts.mockImplementation(async ({ lines }) => ({
        pcm: pcmOf(expectedSeconds(lines)),
        model: 'stub',
      }));
      expect((await h.recitation(7, { voice: 'Orus' }, 'c')).status).toBe(200);
      expect(h.audio.size).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('also rejects a take that is far too short', async () => {
    const tts = vi.fn(async ({ lines }) => ({
      pcm: pcmOf(expectedSeconds(lines) * 0.2),
      model: 'stub',
    }));
    const h = harness({ tts, log: { error: vi.fn(), info: vi.fn() } });
    expect((await h.recitation(7, { voice: 'Orus' })).status).toBe(503);
    expect(h.audio.size).toBe(0);
  });

  it('stored=1 is a lookup that never generates', async () => {
    const tts = stub();
    const h = harness({ tts });
    expect((await h.recitation(7, { voice: 'Orus', stored: '1' })).body).toEqual({ cached: false });
    expect(tts).not.toHaveBeenCalled();
    await h.recitation(7, { voice: 'Orus' });
    const hit = await h.recitation(7, { voice: 'Orus', stored: '1' });
    expect(hit.body).toMatchObject({
      cached: true,
      url: '/api/v2/poems/7/recitation.m4a?voice=Orus',
    });
    expect(tts).toHaveBeenCalledTimes(1);
  });

  it('generates once when two listeners ask at the same moment', async () => {
    const tts = stub();
    const h = harness({ tts });
    await Promise.all([
      h.recitation(7, { voice: 'Zephyr' }, 'a'),
      h.recitation(7, { voice: 'Zephyr' }, 'b'),
    ]);
    expect(tts).toHaveBeenCalledTimes(1);
  });

  it('answers the very first request with the Storage URL when the store returns one', async () => {
    const storage = 'https://x.supabase.co/storage/v1/object/public/recitations/7/Orus.m4a';
    const h = harness({ tts: stub(), putUrl: storage });
    const first = await h.recitation(7, { voice: 'Orus' });
    expect(first.body.url).toBe(storage);
    // Without a Storage URL, the server's own .m4a route is the address (the memory store).
    const mem = harness({ tts: stub() });
    expect((await mem.recitation(7, { voice: 'Orus' })).body.url).toBe(
      '/api/v2/poems/7/recitation.m4a?voice=Orus'
    );
  });

  it('refuses a voice it does not know, a bad id, and a poem that does not exist', async () => {
    const tts = stub();
    const h = harness({ tts });
    expect((await h.recitation(7, { voice: 'Nobody' })).status).toBe(400);
    expect((await h.recitation(7, { voice: 'Leda' })).status).toBe(400); // shortlisted out (#769)
    expect((await h.recitation('x', { voice: 'Orus' })).status).toBe(400);
    expect((await h.recitation(99, { voice: 'Orus' })).status).toBe(404);
    expect((await h.wav(7, { voice: 'Orus' })).status).toBe(404);
    expect(tts).not.toHaveBeenCalled();
  });

  it('limits how many recitations one visitor can start in an hour, but still serves stored ones', async () => {
    const tts = stub();
    const poems = Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8].map((i) => [i, 'سطر']));
    const h = harness({ tts, poems });
    const statuses = [];
    for (let i = 1; i <= 8; i++)
      statuses.push((await h.recitation(i, { voice: 'Orus' }, '9.9.9.9')).status);
    expect(statuses.filter((s) => s === 429)).toHaveLength(2);
    expect((await h.recitation(1, { voice: 'Orus' }, '9.9.9.9')).status).toBe(200);
  });

  it('says so when no key is set and nothing is stored', async () => {
    vi.stubEnv('GEMINI_API_KEY', '');
    vi.stubEnv('TTS_FAKE', '');
    const h = harness({ tts: geminiTts });
    const r = await h.recitation(7, { voice: 'Orus' });
    expect(r.status).toBe(503);
    expect(h.audio.size).toBe(0);
  });

  it('TTS_FAKE gives a short tone, never reaching Gemini', async () => {
    vi.stubEnv('TTS_FAKE', '1');
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const h = harness({ tts: geminiTts });
    const r = await h.recitation(7, { voice: 'Orus' });
    expect(r.body.duration).toBeGreaterThan(0);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('keeps the audio in Storage and only the small facts in the database', async () => {
    const calls = [];
    const stored = [];
    vi.stubGlobal(
      'fetch',
      async (url, init) => (calls.push({ url, init }), { ok: true, status: 200 })
    );
    const pool = {
      query: async (sql, args) => {
        if (sql.includes('INSERT INTO poem_audio')) stored.push(args);
        if (sql.includes('SELECT path'))
          return {
            rows: stored.map((a) => ({
              path: a[2],
              line_starts: JSON.parse(a[3]),
              duration: a[4],
            })),
          };
        return { rows: [] };
      },
    };
    const store = supabaseRecitations(pool, { url: 'https://x.supabase.co/', key: 'k' });
    const saved = await store.put(7, 'Orus', {
      audio: Buffer.from('RIFF'),
      lineStarts: [0, 1],
      duration: 2,
      model: 'm',
    });
    const digest = createHash('sha256').update('RIFF').digest('hex');
    const path = `7/Orus/${digest}.m4a`;
    expect(calls[0].url).toBe(`https://x.supabase.co/storage/v1/object/recitations/${path}`);
    // The first answer must already point at Storage: the server keeps no copy to serve.
    expect(saved.url).toBe(`https://x.supabase.co/storage/v1/object/public/recitations/${path}`);
    expect(stored[0][2]).toBe(path);
    expect(stored[0]).not.toContain(calls[0].init.body);
    expect(await store.get(7, 'Orus')).toMatchObject({
      url: saved.url,
      lineStarts: [0, 1],
    });
  });

  it('returns alignment for an excerpt on first and stored plays, with verse fallback after a text edit', async () => {
    const tts = stub();
    const poems = { 7: 'سطر أول * سطر ثان * سطر ثالث' };
    const wordStarts = [
      [0.1, 0.3],
      [1, null],
      [2, 2.3],
    ];
    const align = vi.fn(async ({ lines }) => ({
      version: 'arabic-ctc-v1',
      textHash: textHash(lines),
      lineStarts: [0, 1, 2],
      wordStarts,
    }));
    const h = harness({ tts, poems, align, excerpts: [7] });
    expect((await h.recitation(7, { stored: '1' })).body).toEqual({ cached: false });
    expect(align).not.toHaveBeenCalled();
    // The first play answers at once with verse timing; the cues arrive from the background pass.
    expect((await h.recitation(7)).body).not.toHaveProperty('wordStarts');
    await h.aligned();
    expect((await h.recitation(7, { stored: '1' })).body).toMatchObject({
      wordStarts,
      cached: true,
    });
    poems[7] = 'سطر آخر * سطر ثان * سطر ثالث';
    expect((await h.recitation(7)).body).not.toHaveProperty('wordStarts');
    expect(align).toHaveBeenCalledTimes(1);
    expect(tts).toHaveBeenCalledTimes(1);
  });

  it('retries a busy worker in the background and stores its cues after the first REST recording', async () => {
    vi.stubEnv('RECITATION_ALIGNER', 'worker');
    vi.stubEnv('RECITATION_ALIGNER_URL', 'http://aligner.test');
    vi.stubEnv('RECITATION_ALIGNER_TOKEN', 'token');
    vi.stubEnv('RECITATION_ALIGNER_TIMEOUT_MS', '5000');
    vi.stubEnv('TTS_FAKE', '0');
    const wordStarts = [
      [0.1, 0.3],
      [1, 1.2],
      [2, 2.3],
    ];
    const worker = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(
        Response.json({ version: 'arabic-ctc-v1', lineStarts: [0, 1, 2], wordStarts })
      );
    vi.stubGlobal('fetch', worker);
    const tts = stub();
    const h = harness({ tts });
    expect((await h.recitation(7)).body).not.toHaveProperty('wordStarts');
    await h.aligned();
    expect((await h.recitation(7, { stored: '1' })).body).toMatchObject({
      cached: true,
      wordStarts,
    });
    expect(tts).toHaveBeenCalledTimes(1);
    expect(worker).toHaveBeenCalledTimes(2);
    expect(worker.mock.calls[0][1].signal).toBe(worker.mock.calls[1][1].signal);
  });

  it('stores playable audio with verse timing when the aligner is unavailable', async () => {
    const align = vi.fn().mockRejectedValue(new Error('worker unavailable'));
    const h = harness({ tts: stub(), align });
    const result = await h.recitation(7);
    expect(result.status).toBe(200);
    await h.aligned();
    expect(result.body).not.toHaveProperty('wordStarts');
    expect(h.written).toEqual([]);
    expect((await h.recitation(7, { stored: '1' })).body.cached).toBe(true);
  });

  it('answers before alignment finishes, and writes only word_alignment once it does', async () => {
    let finish;
    const lines = ['سطر أول', 'سطر ثان', 'سطر ثالث'];
    const align = vi.fn(
      ({ lines: l }) =>
        new Promise((resolve) => {
          finish = () =>
            resolve({
              version: 'fc-quran-int8-v1',
              textHash: textHash(l),
              lineStarts: [0, 1, 2],
              wordStarts: [
                [0.1, 0.3],
                [1, 1.2],
                [2, 2.3],
              ],
            });
        })
    );
    const h = harness({ tts: stub(), align, poems: { 7: lines.join(' * ') } });
    const first = await h.recitation(7); // resolves while align is still pending
    expect(first.status).toBe(200);
    expect(first.body).not.toHaveProperty('wordStarts');
    expect(h.written).toEqual([]);
    await vi.waitFor(() => expect(align).toHaveBeenCalledTimes(1));
    finish();
    await h.aligned();
    expect(h.written).toHaveLength(1);
    expect(h.written[0]).toMatchObject({ id: 7, voice: 'Enceladus' });
  });

  it('writes the background cues only WHERE poem_id, voice and path match, and nothing else', async () => {
    const queries = [];
    const pool = {
      query: async (sql, args) => {
        queries.push({ sql, args });
        return { rowCount: 0, rows: [] };
      },
    };
    const store = supabaseRecitations(pool, { url: 'https://x.supabase.co', key: 'k' });
    const cues = { version: 'fc-quran-int8-v1', wordStarts: [[0]] };
    expect(await store.setAlignment(7, 'Orus', '7/Orus/abc.m4a', cues)).toBe(0);
    expect(queries).toHaveLength(1);
    expect(queries[0].sql).toBe(
      'UPDATE poem_audio SET word_alignment = $4 WHERE poem_id = $1 AND voice = $2 AND path = $3'
    );
    expect(queries[0].args).toEqual([7, 'Orus', '7/Orus/abc.m4a', JSON.stringify(cues)]);
  });

  it('shares the length out by letters, and wraps PCM as a WAV', () => {
    expect(lineStartsFor(['اااا', 'ا'], 5)).toEqual([0, 4]);
    const wav = pcmToWav(Buffer.alloc(100));
    expect(wav.length).toBe(144);
    expect(wav.readUInt32LE(24)).toBe(24000);
  });

  it('plays the hand-picked Iapetus recording of 85954 when the reader is on Orus', async () => {
    const tts = stub();
    const h = harness({ tts, poems: { 85954: 'سطر أول * سطر ثان' } });
    h.audio.set('85954:Iapetus', {
      audio: Buffer.from('x'),
      lineStarts: [0, 3],
      duration: 6,
      model: 'manual-override',
    });
    const r = await h.recitation(85954, { voice: 'Orus' });
    expect(r.body).toMatchObject({ cached: true, duration: 6 });
    expect(tts).not.toHaveBeenCalled();
  });

  it('never wraps a RIFF payload in a second header', () => {
    const wav = pcmToWav(riffWithC2pa(Buffer.alloc(100, 1)));
    expect(wav.length).toBe(144);
    expect(wav.subarray(44).equals(Buffer.alloc(100, 1))).toBe(true);
  });
});

// A synthetic copy of what 3.8 REST returns: RIFF, fmt, data, then a ~7.7 KB C2PA provenance chunk.
function riffWithC2pa(pcm, { odd = false } = {}) {
  const chunk = (id, body) => {
    const h = Buffer.alloc(8);
    h.write(id, 0, 'latin1');
    h.writeUInt32LE(body.length, 4);
    return Buffer.concat([h, body, body.length % 2 ? Buffer.alloc(1) : Buffer.alloc(0)]);
  };
  const fmt = Buffer.alloc(16);
  fmt.writeUInt16LE(1, 0);
  fmt.writeUInt16LE(1, 2);
  fmt.writeUInt32LE(24000, 4);
  fmt.writeUInt32LE(48000, 8);
  fmt.writeUInt16LE(2, 12);
  fmt.writeUInt16LE(16, 14);
  const body = Buffer.concat([
    Buffer.from('WAVE'),
    chunk('fmt ', fmt),
    chunk('data', odd ? pcm.subarray(0, pcm.length - 1) : pcm),
    chunk('C2PA', Buffer.alloc(7700, 0x7f)),
  ]);
  const head = Buffer.alloc(8);
  head.write('RIFF', 0, 'latin1');
  head.writeUInt32LE(body.length, 4);
  return Buffer.concat([head, body]);
}

describe('C2PA, gates and m4a (3.8 Flash)', () => {
  const pcm = Buffer.alloc(48000, 3);
  it('keeps only the data chunk of a RIFF WAV and drops the trailing C2PA chunk', () => {
    expect(rawPcm(riffWithC2pa(pcm)).equals(pcm)).toBe(true);
    const odd = rawPcm(riffWithC2pa(pcm, { odd: true }));
    expect(odd.length).toBe(pcm.length - 1);
  });
  it('passes raw PCM through unchanged and rejects a RIFF with no data chunk', () => {
    expect(rawPcm(pcm)).toBe(pcm);
    const noData = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WAVE')]);
    expect(() => rawPcm(noData)).toThrow(/no data chunk/);
  });
  it('builds exactly the 25 Nov recipe body', () => {
    expect(ttsBody({ lines: ['أ', 'ب'], voice: 'Orus' })).toEqual({
      contents: [{ parts: [{ text: 'أ\nب', speech_metadata: { style: RECITATION_PERSONA } }] }],
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Orus' } } },
      },
    });
  });
  it('flags refusals and cut-offs, never missing lines', () => {
    expect(takeProblem({ finishReason: 'STOP', hasAudio: true })).toBeNull();
    expect(takeProblem({ finishReason: 'STOP', hasAudio: false })).toBe('refusal');
    expect(takeProblem({ blockReason: 'SAFETY', hasAudio: true })).toBe('refusal');
    expect(takeProblem({ finishReason: 'MAX_TOKENS', hasAudio: true })).toBe('cutoff');
    const data = {
      candidates: [
        {
          finishReason: 'STOP',
          content: { parts: [{ inlineData: { data: riffWithC2pa(pcm).toString('base64') } }] },
        },
      ],
    };
    const r = parseTtsResponse(data);
    expect(r.problem).toBeNull();
    expect(r.pcm.equals(pcm)).toBe(true);
  });
  it('the length guard fits 3.8 pace: round-6 takes (0.5 to 0.79 of 3.5 letters/s) pass', () => {
    const line = 'ا'.repeat(52); // about 10 s at 5.2 letters a second
    expect(plausibleDuration([line], 10)).toBe(true);
    expect(plausibleDuration([line], 7.5)).toBe(true);
    expect(plausibleDuration([line], 3)).toBe(false);
    expect(plausibleDuration([line], 25)).toBe(false);
  });
  it('encodes PCM as an AAC m4a at 64 kbps', async () => {
    const tone = Buffer.alloc(24000 * 2 * 2);
    for (let i = 0; i < tone.length / 2; i++)
      tone.writeInt16LE(Math.round(Math.sin(i / 20) * 3000), i * 2);
    const m4a = await pcmToM4a(tone);
    expect(m4a.subarray(4, 8).toString()).toBe('ftyp');
    expect(m4a.length).toBeLessThan(2 * 8000 * 1.3); // 2 s at 64 kbps
  });
});
