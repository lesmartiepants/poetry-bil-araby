import express from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { geminiText, registerRedesign2 } from '../../server/redesign2.js';

const arabic = 'قِفَا  نَبْكِ مِنْ ذِكْرَى * وَمَنْزِلِ';
const answer = { word: 'نَبْكِ', translation: 'let us weep' };

function harness({ saved, write, gemini = vi.fn().mockResolvedValue(answer) } = {}) {
  const app = express();
  const pool = {
    query: vi.fn(async (sql, params) => {
      if (sql.includes('FROM poem_ai_text a')) {
        return { rows: saved ? [{ payload: saved }] : [] };
      }
      if (sql.includes('p.cached_explanation')) return { rows: [{ arabic }] };
      if (sql.includes('INSERT INTO poem_ai_text')) {
        await write;
        saved = params[3];
        return { rows: [] };
      }
      throw new Error(`Unexpected query: ${sql}`);
    }),
  };
  const log = { error: vi.fn() };
  registerRedesign2(app, { pool, log, contentExpr: () => 'p.content', gemini });
  return {
    read: (details = false) =>
      request(app).get(
        `/api/v2/poems/24/ai?kind=gloss&line=0&word=1${details ? '&details=1' : ''}`
      ),
    pool,
    log,
    gemini,
  };
}

describe('word meaning lookup', () => {
  it.each([
    { meaning: 'The poet asks his companions to weep.' },
    { translation: 'let us weep' },
    { ...answer, root: 'ب ك ي', family: [{ ar: 'بُكَاء', en: 'weeping' }] },
  ])('serves a cached gloss with the strings older clients expect: %o', async (saved) => {
    const { read, pool, gemini } = harness({ saved });
    await read().expect(200, { word: '', root: '', ...saved, cached: true });
    expect(pool.query).toHaveBeenCalledOnce();
    expect(gemini).not.toHaveBeenCalled();
  });

  it('serves the contextual phrase while the cache write is pending and reuses it after the write', async () => {
    const { promise, resolve } = Promise.withResolvers();
    const { read, pool, gemini } = harness({ write: promise });
    try {
      await read()
        .timeout({ deadline: 2_000 })
        .expect(200, { ...answer, root: '' });
      expect(gemini).toHaveBeenCalledExactlyOnceWith('gloss', {
        verse: 'قِفَا  نَبْكِ مِنْ ذِكْرَى',
        token: 'نَبْكِ',
      });
      expect(pool.query).toHaveBeenCalledWith(
        expect.stringContaining('WHERE poem_ai_text.payload = $6'),
        [24, 'gloss', '0:1', answer, 'gemini-3.5-flash-lite', null]
      );
    } finally {
      resolve();
    }
    await read().expect(200, { ...answer, root: '', cached: true });
    expect(gemini).toHaveBeenCalledOnce();
  });

  it('keeps the answer visible if the cache write fails', async () => {
    const { promise, reject } = Promise.withResolvers();
    const { read, log } = harness({ write: promise });
    await read().expect(200, { ...answer, root: '' });
    reject(new Error('DB unavailable'));
    await vi.waitFor(() =>
      expect(log.error).toHaveBeenCalledWith('V2', 'gloss cache: DB unavailable')
    );
  });

  it('repairs an empty cached meaning without dropping its saved root', async () => {
    const saved = { translation: ' ', root: 'ب ك ي' };
    const { read, pool } = harness({ saved });
    const payload = { ...answer, root: saved.root };
    await read().expect(200, payload);
    expect(pool.query).toHaveBeenCalledWith(expect.stringContaining('ON CONFLICT'), [
      24,
      'gloss',
      '0:1',
      payload,
      'gemini-3.5-flash-lite',
      saved,
    ]);
  });

  it('does not save a blank translation', async () => {
    const gemini = vi.fn().mockResolvedValue({ translation: ' ' });
    const { read, pool } = harness({ gemini });
    await read().expect(503);
    expect(pool.query).toHaveBeenCalledTimes(2);
  });

  it('fetches and saves optional details under a different key', async () => {
    const meaning = 'The poet invites his companions to weep.';
    const gemini = vi.fn().mockResolvedValue({ meaning });
    const { read, pool } = harness({ gemini });
    await read(true).expect(200, {
      word: answer.word,
      meaning,
      root: '',
      rootMeaning: '',
      built: '',
      family: [],
      otherSenses: '',
    });
    expect(gemini).toHaveBeenCalledExactlyOnceWith('glossDetails', {
      verse: 'قِفَا  نَبْكِ مِنْ ذِكْرَى',
      token: answer.word,
    });
    expect(pool.query).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO poem_ai_text'), [
      24,
      'gloss',
      '0:1:details',
      expect.objectContaining({ meaning }),
      'gemini-3.5-flash-lite',
      null,
    ]);
  });
});

describe('gloss model request', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('requests only the translation with Gemini 3.5 Flash-Lite and minimal thinking', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'test');
    const fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: '{"translation":"let us weep"}' }] } }],
      }),
    });
    vi.stubGlobal('fetch', fetch);
    await expect(geminiText('gloss', { verse: 'قِفَا نَبْكِ', token: 'نَبْكِ' })).resolves.toEqual({
      translation: 'let us weep',
    });
    const [[url, options]] = fetch.mock.calls;
    expect(url).toContain('/gemini-3.5-flash-lite:generateContent');
    const body = JSON.parse(options.body);
    expect(body.contents[0].parts[0].text).toContain('Return JSON {"translation": string}');
    expect(body.generationConfig.thinkingConfig).toEqual({ thinkingLevel: 'minimal' });
  });
});
