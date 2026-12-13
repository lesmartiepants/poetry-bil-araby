import { createHash } from 'node:crypto';
import { Buffer } from 'node:buffer';
import process from 'node:process';
import poemLengths from '../web/core/logic/poem-lengths.json' with { type: 'json' };
import {
  PCM_RATE,
  TTS_MODEL,
  pcmSeconds,
  parseTtsResponse,
  pcmToM4a,
  rawPcm,
  ttsBody,
} from './recitation.js';
import { alignRecitation, matchingAlignment } from './word-alignment.js';
import { createAlignmentQueue } from './alignment-queue.js';
import { cardRequest, renderCardPng } from './share-card.js';
import {
  byFit,
  chooseDoors,
  doorPools,
  ERA_NAMES,
  guideScore,
  parseSteer,
  uniqueHooks,
  wordDoors,
} from '../web/core/logic/guide.js';

// ReDesign2 API (web/ at /new). Kept apart from the endpoints today's app uses,
// under /api/v2, so the old app keeps working until cut-over.
//
// Shapes match web/core/types.ts. Lines are the poem's '*'-separated hemistichs;
// English lines come from cached_translation split the same way.

// A hand-picked recording that stands in for a voice on one poem: poem id -> { requested voice: stored voice }.
// 85954 (To My Mother): the reader's Iapetus take, starred best, plays when the reader is on Orus.
export const PREFERRED_RECORDING = { 85954: { Orus: 'Iapetus' } };
export const preferredVoice = (id, voice) => PREFERRED_RECORDING[id]?.[voice] ?? voice;

const SEP = /\s*\*\s*|\n+/;
export const splitLines = (s) =>
  s
    ? s
        .split(SEP)
        .map((x) => x.trim())
        .filter(Boolean)
    : [];
const BAND_META = {
  gentle: {
    en: 'Gentle',
    ar: 'سهل',
    line: 'Plain words and direct images: a good place to start, in any era.',
  },
  measured: { en: 'Measured', ar: 'متوسّط', line: 'Richer rhetoric and some allusion.' },
  demanding: { en: 'Demanding', ar: 'عميق', line: 'Classical vocabulary and dense allusion.' },
};
const ERA_EN = ERA_NAMES;
const ERA_START_ORDER = [
  'jahili',
  'mukhadram',
  'islamic',
  'umayyad',
  'abbasid',
  'andalusian',
  'ayyubi',
  'mamluki',
  'ottoman',
  'modern',
];

/** Equal-weight difficulty bands from an accessibility histogram (same rule as web/core/logic/bands.ts). */
export function deriveBands(histogram) {
  const b = histogram.filter((x) => x.poemCount > 0).sort((a, c) => a.min - c.min);
  const total = b.reduce((n, x) => n + x.poemCount, 0);
  if (!total) return [];
  const keys = ['gentle', 'measured', 'demanding'];
  const out = [];
  let cursor = 0;
  let lower = b[0].min;
  let running = 0;
  for (let i = 0; i < 3; i += 1) {
    const last = i === 2;
    const target = (total * (i + 1)) / 3;
    let n = 0;
    while (cursor < b.length && (last || running + n < target)) {
      n += b[cursor].poemCount;
      cursor += 1;
      if (!last && running + n >= target) break;
    }
    if (n === 0 && !last) continue;
    const upper = last ? b[b.length - 1].max : b[cursor - 1].max;
    out.push({ min: lower, max: upper, poemCount: n });
    running += n;
    lower = upper;
    if (cursor >= b.length) break;
  }
  return out.map((x, i) => ({ key: keys[i], ...BAND_META[keys[i]], ...x }));
}

// ── Developer panel: recent server requests and errors ─────────────────────
const recentEvents = [];
/** Mount early (before routes) so every /api request lands in the timeline. */
export function devEventsMiddleware(req, res, next) {
  const start = Date.now();
  res.on('finish', () => {
    recentEvents.unshift({
      at: start,
      kind: res.statusCode >= 400 ? 'error' : 'request',
      source: 'server',
      text: `${req.method} ${req.originalUrl} ${res.statusCode} ${Date.now() - start}ms`,
    });
    if (recentEvents.length > 200) recentEvents.pop();
  });
  next();
}

// Existing poem notes may quote an Arabic title inside otherwise English prose.
function poetInsight(note, bioEn) {
  const latinLetters =
    typeof note === 'string' ? (note.match(/\p{Script=Latin}/gu)?.length ?? 0) : 0;
  const arabicLetters =
    typeof note === 'string' ? (note.match(/\p{Script=Arabic}/gu)?.length ?? 0) : 0;
  return latinLetters > arabicLetters ? note.trim() : (bioEn?.trim() ?? '');
}

// ── Gemini, server-side only (no key ever reaches the client) ──────────────
const PROMPTS = {
  explanation: ({ arabic, poet }) =>
    `You are a guide to Arabic poetry for English readers. Poem by ${poet}:\n${arabic.join('\n')}\n\nReturn JSON {"meaning": string (one paragraph, plain English, what the poem says and how)}.`,
  gloss: ({ verse, token }) =>
    `Arabic verse: ${verse}\nSelected word: ${token}\n` +
    'Give a short natural English phrase for only the selected word in this verse. Preserve number, ' +
    'person, and the sense of any attached particles or pronouns. Use the verse to choose the sense. ' +
    'Return JSON {"translation": string} with no explanation or trailing punctuation.',
  glossDetails: ({ verse, token }) =>
    `Arabic verse: ${verse}\nSelected word: ${token}\n` +
    'Explain the selected word as used in this verse, including its grammatical function and any attached particles. ' +
    'Use clear contemporary English. Supply a root only when applicable and certain. ' +
    'Choose up to two distinct and familiar same-root words, excluding the selected word. Prefer a helpful base word ' +
    'and a related form that clarifies the selected word. Return fewer when a second example adds little. ' +
    'Use otherSenses only for a distinct meaning of the selected word. ' +
    'Return JSON {"meaning": one short sentence in context, "root": spaced Arabic root letters or empty, ' +
    '"rootMeaning": short English phrase or empty, "built": short plain English explanation or empty, ' +
    '"family": up to two same-root examples with {"ar": Arabic, "en": English}, "otherSenses": short note or empty}.',
};
const GLOSS_MODEL = 'gemini-3.5-flash-lite';
const nonblank = (value) => typeof value === 'string' && value.trim().length > 0;
const stringField = { type: 'string' };
const GLOSS_SCHEMAS = {
  gloss: {
    type: 'object',
    properties: { translation: stringField },
    required: ['translation'],
  },
  glossDetails: {
    type: 'object',
    properties: {
      meaning: stringField,
      root: stringField,
      rootMeaning: stringField,
      built: stringField,
      family: {
        type: 'array',
        items: {
          type: 'object',
          properties: { ar: stringField, en: stringField },
          required: ['ar', 'en'],
        },
      },
      otherSenses: stringField,
    },
    required: ['meaning'],
  },
};

// Tabs opened before the meaning-only reader shipped still expect these two strings.
const glossResponse = (payload) => ({
  ...payload,
  word: payload.word ?? '',
  root: payload.root ?? '',
});

export async function geminiText(kind, input, onInvalid = () => {}) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return null;
  const schema = GLOSS_SCHEMAS[kind];
  const model = schema ? GLOSS_MODEL : 'gemini-2.5-flash';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`;
  const options = {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: PROMPTS[kind](input) }] }],
      generationConfig: {
        responseMimeType: 'application/json',
        ...(schema && {
          responseJsonSchema: schema,
          thinkingConfig: { thinkingLevel: 'minimal' },
        }),
      },
    }),
    signal: AbortSignal.timeout(12_000),
  };
  const attempts = kind === 'glossDetails' ? 2 : 1;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const res = await fetch(url, options);
    if (!res.ok) throw new Error(`Gemini ${res.status}`);
    const data = await res.json();
    const candidate = data.candidates?.[0];
    if (!schema) return JSON.parse(candidate?.content?.parts?.[0]?.text ?? 'null');
    const { answer, problem } = parseGlossCandidate(
      candidate,
      schema.required[0],
      data.promptFeedback
    );
    if (!problem) return answer;
    onInvalid(`${kind} attempt ${attempt}: ${problem}`);
    if (options.signal.aborted) break;
  }
  return null;
}

function parseGlossCandidate(candidate, field, promptFeedback) {
  if (!candidate) {
    return { problem: `no candidate (${promptFeedback?.blockReason ?? 'no block reason'})` };
  }
  if (candidate.finishReason && candidate.finishReason !== 'STOP') {
    return { problem: `finish reason ${candidate.finishReason}` };
  }
  const text = candidate.content?.parts
    ?.filter((part) => !part.thought && typeof part.text === 'string')
    .map((part) => part.text)
    .join('');
  if (!nonblank(text)) return { problem: 'no answer text' };
  let answer;
  try {
    answer = JSON.parse(text);
  } catch {
    return { problem: 'malformed JSON' };
  }
  return nonblank(answer?.[field]) ? { answer } : { problem: `missing or invalid ${field}` };
}

// ── Recitation: Gemini TTS, server-side only ───────────────────────────────
// The six shortlisted voices the player offers (web/core/voices.ts, #769); anything else is a 400.
// Keep in step with that list: the others stay commented out there until they are re-auditioned.
export const TTS_VOICES = ['Orus', 'Enceladus', 'Iapetus', 'Zephyr', 'Autonoe', 'Sulafat'];

/** 16-bit mono PCM to a WAV file. */
export function pcmToWav(pcm, rate = PCM_RATE) {
  pcm = rawPcm(pcm); // never wrap a RIFF payload (Gemini's WAV, C2PA chunk and all): only its raw samples
  const head = Buffer.alloc(44);
  head.write('RIFF', 0);
  head.writeUInt32LE(36 + pcm.length, 4);
  head.write('WAVEfmt ', 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24);
  head.writeUInt32LE(rate * 2, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write('data', 36);
  head.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([head, pcm]);
}

// A recitation that runs far too long (the model reads the directions aloud, or pads) or far too short is not stored:
// one bad take would be served from the cache forever. Recitation speed is about 5.2 Arabic letters a second (3.8 Flash).
export const LETTERS_PER_SECOND = 5.2; // 3.8 Flash recites faster: the round-6 takes ran 0.74 to 1.17 of this
export const TTS_MAX_RATIO = 1.8; // longer than this many times the expected length is rejected
export const TTS_MIN_RATIO = 0.6; // shorter than this fraction is rejected
export const TTS_NEGATIVE_TTL_MS = 10 * 60_000; // a poem+voice whose two takes were both refused is not retried for this long

const letterCount = (line) => Math.max(1, line.replace(/[\sً-ٰٟـ]/g, '').length);
/** Roughly how long the lines take to recite, in seconds. */
export const expectedSeconds = (lines) =>
  lines.reduce((n, l) => n + letterCount(l), 0) / LETTERS_PER_SECOND;
/** Is this duration plausible for these lines? */
export const plausibleDuration = (lines, seconds) => {
  const expected = expectedSeconds(lines);
  return seconds <= expected * TTS_MAX_RATIO && seconds >= expected * TTS_MIN_RATIO;
};

/** Where each line starts, in seconds: the total length shared out by letters per line (REST TTS returns no timings). */
export function lineStartsFor(lines, seconds) {
  const weight = lines.map((l) => Math.max(1, l.replace(/[\sً-ٰٟـ]/g, '').length));
  const total = weight.reduce((a, b) => a + b, 0);
  let at = 0;
  return weight.map((w) => {
    const start = Math.round(at * 100) / 100;
    at += (w / total) * seconds;
    return start;
  });
}

/** Raw PCM for the lines in one voice. TTS_FAKE=1 returns a quiet tone instead (CI and local runs without a key). */
export async function geminiTts({ lines, voice }) {
  if (process.env.TTS_FAKE === '1') {
    const seconds = Math.max(2, lines.length * 2);
    const pcm = Buffer.alloc(Math.round(seconds * PCM_RATE) * 2);
    for (let i = 0; i < pcm.length / 2; i++)
      pcm.writeInt16LE(Math.round(Math.sin((i / PCM_RATE) * 2 * Math.PI * 220) * 600), i * 2);
    return { pcm, model: 'fake' };
  }
  const key = process.env.GEMINI_API_KEY;
  if (!key) return null;
  // Gemini 3.8 Flash TTS, the 25 Nov recipe. No fallback model: a failure is a failure (the route retries once, then refuses).
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${TTS_MODEL}:generateContent`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify(ttsBody({ lines, voice })),
      signal: AbortSignal.timeout(120_000),
    }
  );
  if (!res.ok) throw new Error(`Gemini TTS ${res.status}`);
  const { pcm, problem } = parseTtsResponse(await res.json());
  return { pcm: pcm ?? Buffer.alloc(0), model: TTS_MODEL, problem };
}

/** Where finished recitations live. Memory: lost on restart, for CI and local runs with no Storage. */
const memory = new Map();
export function memoryRecitations() {
  return {
    async get(id, voice) {
      const r = memory.get(`${id}:${voice}`);
      return r
        ? { url: null, lineStarts: r.lineStarts, duration: r.duration, alignment: r.alignment }
        : null;
    },
    async put(id, voice, row) {
      memory.set(`${id}:${voice}`, row);
    },
    /** Memory rows have no path: the take is the one stored a moment ago. */
    async setAlignment(id, voice, _path, alignment) {
      const r = memory.get(`${id}:${voice}`);
      if (!r) return 0;
      r.alignment = alignment;
      return 1;
    },
    async read(id, voice) {
      return memory.get(`${id}:${voice}`)?.audio ?? null;
    },
  };
}
/** The delivery file is addressed by its bytes, so replacing a take never changes a published URL. */
export function supabaseRecitations(pool, { url, key }) {
  const root = url.replace(/\/$/, '');
  const publicRow = (row) => ({
    path: row.path,
    url: `${root}/storage/v1/object/public/recitations/${row.path}`,
    lineStarts: row.line_starts,
    duration: Number(row.duration),
    alignment: row.word_alignment,
  });
  const get = async (id, voice) => {
    const { rows } = await pool.query(
      'SELECT path, line_starts, duration, word_alignment FROM poem_audio WHERE poem_id = $1 AND voice = $2',
      [id, voice]
    );
    return rows.length ? publicRow(rows[0]) : null;
  };
  return {
    get,
    async put(id, voice, row) {
      const revision = createHash('sha256').update(row.audio).digest('hex');
      const path = `${id}/${voice}/${revision}.m4a`;
      const up = await fetch(`${root}/storage/v1/object/recitations/${path}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${key}`,
          apikey: key,
          'Content-Type': 'audio/mp4',
          'Cache-Control': 'max-age=31536000',
          'x-upsert': 'true',
        },
        body: row.audio,
        signal: AbortSignal.timeout(30_000),
      });
      if (!up.ok) throw new Error(`Storage ${up.status}`);
      const { rows } = await pool.query(
        `INSERT INTO poem_audio (poem_id, voice, path, line_starts, duration, model, word_alignment)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (poem_id, voice) ${
           row.replace
             ? 'DO UPDATE SET path = EXCLUDED.path, line_starts = EXCLUDED.line_starts, duration = EXCLUDED.duration, model = EXCLUDED.model, word_alignment = EXCLUDED.word_alignment'
             : 'DO NOTHING'
         }
         RETURNING path, line_starts, duration, word_alignment`,
        [
          id,
          voice,
          path,
          JSON.stringify(row.lineStarts),
          row.duration,
          row.model,
          row.alignment ?? null,
        ]
      );
      // Another batch or API instance can have published a different take while we generated.
      return rows.length ? publicRow(rows[0]) : get(id, voice);
    },
    /** The background write: ONLY word_alignment, and only while the stored take is still this one (same path). */
    async setAlignment(id, voice, path, alignment) {
      const { rowCount } = await pool.query(
        'UPDATE poem_audio SET word_alignment = $4 WHERE poem_id = $1 AND voice = $2 AND path = $3',
        [id, voice, path, JSON.stringify(alignment)]
      );
      return rowCount;
    },
    async read() {
      return null; // served from Storage directly
    },
  };
}

export function registerRedesign2(
  app,
  { pool, log, contentExpr, servingFilters, gemini, tts, recitations, align = alignRecitation }
) {
  const servable = (alias = 'p', filters) =>
    `${alias}.id IN (SELECT p.id FROM poems p WHERE p.full_poem_id IS NULL ${servingFilters(filters)})`;
  let bandsCache = null;

  async function bands() {
    if (bandsCache && Date.now() - bandsCache.at < 10 * 60_000) return bandsCache.bands;
    const { rows } = await pool.query(`
      SELECT width_bucket(p.accessibility_score, 0, 10, 40) AS bucket, COUNT(*)::int AS n
      FROM poems p WHERE p.accessibility_score IS NOT NULL AND ${servable()} GROUP BY 1 ORDER BY 1`);
    const hist = rows.map((r) => ({
      min: (r.bucket - 1) * 0.25,
      max: r.bucket * 0.25,
      poemCount: r.n,
    }));
    const b = deriveBands(hist);
    bandsCache = { at: Date.now(), bands: b };
    return b;
  }
  const bandOf = (score, b) =>
    score == null || !b.length
      ? 'measured'
      : (b.find((x) => score <= x.max) ?? b[b.length - 1]).key;

  const MOTIF_TAGS = `
    SELECT v.key, pc.confidence FROM poem_categories pc
     JOIN category_values v ON v.id = pc.value_id
     JOIN category_dimensions d ON d.id = v.dimension_id
     WHERE pc.poem_id = p.id AND d.key = 'motif' AND pc.confidence >= 75`;
  const POEM_SELECT = (guide = false) => `
    SELECT p.id, p.title, p.title_en, p.full_poem_id, ${contentExpr()} AS arabic, p.cached_translation, p.accessibility_score,
           p.mood_primary, p.poet_id, po.era_id,
           po.slug AS poet_slug, po.name AS poet_ar, COALESCE(po.name_en, po.name) AS poet_en, e.slug AS era_key,
           COALESCE((SELECT array_agg(v.key ORDER BY pc.confidence DESC) FROM poem_categories pc
                     JOIN category_values v ON v.id = pc.value_id JOIN category_dimensions d ON d.id = v.dimension_id
                     WHERE pc.poem_id = p.id AND d.key = 'mood'), '{}') AS feeling_keys${
                       guide
                         ? `,
           (SELECT lower(v.label_en) FROM category_values v JOIN category_dimensions d ON d.id = v.dimension_id
             WHERE d.key = 'mood' AND v.key = p.mood_primary) AS mood_label,
           ARRAY(SELECT tags.key FROM (${MOTIF_TAGS}) tags ORDER BY tags.confidence DESC, tags.key) AS motif_keys`
                         : ''
                     }
    FROM poems p JOIN poets po ON po.id = p.poet_id LEFT JOIN eras e ON e.id = po.era_id`;

  const summary = (r) => {
    const lines = splitLines(r.arabic);
    return {
      id: String(r.id),
      slug: String(r.id),
      titleAr: r.title,
      titleEn: r.title_en || r.title,
      firstLineAr: lines[0] ?? '',
      poetSlug: r.poet_slug,
      poetAr: r.poet_ar,
      poetEn: r.poet_en,
      eraKey: r.era_key ?? 'unknown',
    };
  };
  const full = (r, b) => {
    const ar = splitLines(r.arabic);
    const en = splitLines(r.cached_translation);
    return {
      ...summary(r),
      lines: ar.map((x, i) => ({ ar: x, en: en[i] ?? '' })),
      feelingKeys: r.feeling_keys ?? [],
      band: bandOf(r.accessibility_score, b),
      readingMinutes: Math.max(1, Math.ceil(ar.length / 8)),
      ...(r.full_poem_id == null ? {} : { fullPoemId: String(r.full_poem_id) }),
    };
  };
  const fail = (res, label, err) => {
    log.error('V2', `${label}: ${err.message}`);
    res.status(500).json({ error: 'Internal server error' });
  };

  // ── Poems ────────────────────────────────────────────────────────────────
  // Next poem: a random draw, the best fit for the guide's settings among a handful.
  app.get('/api/v2/poems/next', async (req, res) => {
    try {
      const exclude = String(req.query.exclude ?? '')
        .split(',')
        .map(Number)
        .filter(Boolean);
      const [{ rows }, b] = await Promise.all([
        pool.query(
          `${POEM_SELECT()} WHERE ${servable()} AND NOT (p.id = ANY($1::int[])) ORDER BY random() LIMIT 24`,
          [exclude]
        ),
        bands(),
      ]);
      if (!rows.length) return res.status(404).json({ error: 'No poem' });
      const steer = parseSteer(req.query);
      const best = rows.reduce((top, r) =>
        guideScore(r, steer, (s) => bandOf(s, b)) > guideScore(top, steer, (s) => bandOf(s, b))
          ? r
          : top
      );
      res.json(summary(best));
    } catch (e) {
      fail(res, 'next', e);
    }
  });

  app.get('/api/v2/poems/:id', async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) return res.status(404).json({ error: 'Poem not found' });
    try {
      const [{ rows }, b] = await Promise.all([
        pool.query(`${POEM_SELECT()} WHERE p.id = $1`, [id]),
        bands(),
      ]);
      if (!rows.length) return res.status(404).json({ error: 'Poem not found' });
      res.json(full(rows[0], b));
    } catch (e) {
      fail(res, 'poem', e);
    }
  });

  // 7.11–7.14 A share card as a 1080 × 1350 PNG. Cacheable: the query is the card.
  app.get('/api/v2/poems/:id/card.png', async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) return res.status(404).json({ error: 'Poem not found' });
    try {
      const [{ rows }, b] = await Promise.all([
        pool.query(`${POEM_SELECT()} WHERE p.id = $1`, [id]),
        bands(),
      ]);
      if (!rows.length) return res.status(404).json({ error: 'Poem not found' });
      const { spec, error } = cardRequest(full(rows[0], b), req.query);
      if (error) return res.status(400).json({ error });
      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
      res.send(renderCardPng(spec));
    } catch (e) {
      fail(res, 'card', e);
    }
  });

  app.get('/api/v2/poems', async (req, res) => {
    try {
      const { feeling, era, band, poet, length } = req.query;
      const lengthBand = poemLengths.find((item) => item.key === length);
      if (length !== undefined && !lengthBand) return res.json([]);
      // A poet page lists the full author's catalogue. Length shelves apply their own line ranges.
      const authorOnly = Boolean(poet && !feeling && !era && !band && !lengthBand);
      const where = authorOnly
        ? ['p.full_poem_id IS NULL']
        : [servable('p', { useLengthLimit: !lengthBand })];
      const args = [];
      if (lengthBand) {
        // Count the same nonblank, asterisk- or newline-separated lines as splitLines.
        const lineCount = `regexp_count(COALESCE(${contentExpr()}, ''), '[^*[:space:]][^*\n]*')`;
        args.push(lengthBand.min);
        let clause = `${lineCount} >= $${args.length}::int`;
        if (lengthBand.max !== null) {
          args.push(lengthBand.max);
          clause = `${lineCount} BETWEEN $${args.length - 1}::int AND $${args.length}::int`;
        }
        where.push(clause);
      }
      if (feeling) {
        args.push(feeling);
        where.push(
          `EXISTS (SELECT 1 FROM poem_categories pc JOIN category_values v ON v.id = pc.value_id WHERE pc.poem_id = p.id AND v.key = $${args.length})`
        );
      }
      if (era) {
        args.push(era);
        where.push(`e.slug = $${args.length}`);
      }
      if (poet) {
        args.push(poet);
        where.push(`po.slug = $${args.length}`);
      }
      if (band) {
        const b = (await bands()).find((x) => x.key === band);
        if (!b) return res.json([]);
        // The lowest band starts at the bottom of the scale; the others start just above the band below.
        args.push(b.max);
        let clause = `p.accessibility_score <= $${args.length}::real`;
        if (b.key !== 'gentle') {
          args.push(b.min);
          clause += ` AND p.accessibility_score > $${args.length}::real`;
        }
        where.push(clause);
      }
      // Era shelves show the earliest dated poets first, using the same date
      // precedence as poet_century(). The unclassified shelf has no chronology.
      const order =
        era && era !== 'late'
          ? 'COALESCE(po.death_year, po.active_year, po.birth_year) NULLS LAST, p.id'
          : 'p.id';
      const { rows } = await pool.query(
        `${POEM_SELECT()} WHERE ${where.join(' AND ')} ORDER BY ${order}${authorOnly ? '' : ' LIMIT 200'}`,
        args
      );
      res.json(rows.map(summary));
    } catch (e) {
      fail(res, 'list', e);
    }
  });

  // ── AI text: read, or generate and store ─────────────────────────────────
  app.get('/api/v2/poems/:id/ai', async (req, res) => {
    const id = Number(req.params.id);
    const kind = String(req.query.kind ?? 'explanation');
    if (!Number.isInteger(id) || !['explanation', 'gloss', 'doors'].includes(kind))
      return res.status(400).json({ error: 'Bad request' });
    const line = Number(req.query.line) || 0;
    const word = Number(req.query.word) || 0;
    const details = kind === 'gloss' && req.query.details === '1';
    const key = kind === 'gloss' ? `${line}:${word}${details ? ':details' : ''}` : '';
    try {
      // Older clients can still request recommendations through this route.
      if (kind === 'doors') return res.json(await doors(id, parseSteer(req.query)));
      const hit = await pool.query(
        `SELECT a.payload, po.bio_en
         FROM poem_ai_text a
         LEFT JOIN poems p ON p.id = a.poem_id AND a.kind = 'explanation'
         LEFT JOIN poets po ON po.id = p.poet_id
         WHERE a.poem_id = $1 AND a.kind = $2 AND a.key = $3`,
        [id, kind, key]
      );
      const saved = hit.rows[0];
      if (
        saved &&
        (kind === 'explanation' ||
          nonblank(saved.payload?.meaning) ||
          (!details && nonblank(saved.payload?.translation)))
      ) {
        const payload =
          kind === 'gloss'
            ? glossResponse(saved.payload)
            : { ...saved.payload, poet: poetInsight(saved.payload.poet, saved.bio_en) };
        return res.json({ ...payload, cached: true });
      }
      const { rows } = await pool.query(
        `SELECT p.id, ${contentExpr()} AS arabic, p.cached_explanation, po.bio_en, COALESCE(po.name_en, po.name) AS poet_en FROM poems p JOIN poets po ON po.id = p.poet_id WHERE p.id = $1`,
        [id]
      );
      if (!rows.length) return res.status(404).json({ error: 'Poem not found' });
      const r = rows[0];
      if (kind === 'gloss') {
        const verse = splitLines(r.arabic)[line];
        const token = verse?.split(/\s+/).filter(Boolean)[word];
        if (!token) return res.status(404).json({ error: 'Word not found' });
        const answer = await gemini?.(details ? 'glossDetails' : kind, { verse, token });
        if (!nonblank(details ? answer?.meaning : answer?.translation)) {
          return res.status(503).json({ error: 'AI text unavailable' });
        }
        const payload = details
          ? {
              word: token,
              meaning: answer.meaning.trim(),
              root: nonblank(answer.root) ? answer.root.trim() : '',
              rootMeaning: nonblank(answer.rootMeaning) ? answer.rootMeaning.trim() : '',
              built: nonblank(answer.built) ? answer.built.trim() : '',
              family: Array.isArray(answer.family)
                ? answer.family
                    .filter((item) => nonblank(item?.ar) && nonblank(item?.en))
                    .slice(0, 2)
                : [],
              otherSenses: nonblank(answer.otherSenses) ? answer.otherSenses.trim() : '',
            }
          : { ...saved?.payload, word: token, translation: answer.translation.trim() };
        res.json(glossResponse(payload));
        // Express stays running after sending the response. Only replace the unusable row we read,
        // so concurrent lookups or editorial updates cannot overwrite a newer answer.
        try {
          await pool.query(
            `INSERT INTO poem_ai_text (poem_id, kind, key, payload, model)
             VALUES ($1, $2, $3, $4, $5)
             ON CONFLICT (poem_id, kind, key) DO UPDATE
             SET payload = EXCLUDED.payload, model = EXCLUDED.model
             WHERE poem_ai_text.payload = $6 AND poem_ai_text.reviewed_at IS NULL`,
            [id, kind, key, payload, GLOSS_MODEL, saved?.payload ?? null]
          );
        } catch (e) {
          log.error('V2', `gloss cache: ${e.message}`);
        }
        return;
      }
      const answer = r.cached_explanation
        ? { meaning: r.cached_explanation }
        : await gemini?.(kind, { arabic: splitLines(r.arabic), poet: r.poet_en });
      if (!answer) return res.status(503).json({ error: 'AI text unavailable' });
      // The profile fallback belongs in the response so a bio edit reaches old insights.
      const payload = { meaning: answer.meaning };
      await pool.query(
        `INSERT INTO poem_ai_text (poem_id, kind, key, payload, model) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT DO NOTHING`,
        [id, kind, key, payload, gemini ? 'gemini' : 'cached']
      );
      res.json({ ...payload, poet: poetInsight(null, r.bio_en) });
    } catch (e) {
      fail(res, 'ai', e);
    }
  });

  // ── Recitation: one audio file per poem and voice, generated once ───────────
  // GET /api/v2/poems/:id/recitation?voice=      -> audio URL and available cues (generates on a miss)
  // GET /api/v2/poems/:id/recitation.m4a?voice=  -> the audio itself (immutable, so browsers keep it)
  const ttsIp = new Map(); // ip -> recent generation times (only cache misses count)
  const ttsDay = { day: '', n: 0 };
  const ttsRefused = new Map(); // "poem:voice" -> when the pair may be tried again (both takes were off)
  const TTS_PER_IP = Number(process.env.TTS_PER_IP_HOUR) || 6;
  const TTS_PER_DAY = Number(process.env.TTS_DAILY_CAP) || 200;
  const ttsAllowed = (ip) => {
    const today = new Date().toISOString().slice(0, 10);
    if (ttsDay.day !== today) Object.assign(ttsDay, { day: today, n: 0 });
    if (ttsDay.n >= TTS_PER_DAY) return false;
    const recent = (ttsIp.get(ip) ?? []).filter((t) => Date.now() - t < 3_600_000);
    if (recent.length >= TTS_PER_IP) return false;
    ttsIp.set(ip, [...recent, Date.now()]);
    ttsDay.n++;
    return true;
  };
  // Gemini word alignment (the fallback) spends the same daily budget as a recitation.
  const geminiBudget = () => {
    const today = new Date().toISOString().slice(0, 10);
    if (ttsDay.day !== today) Object.assign(ttsDay, { day: today, n: 0 });
    if (ttsDay.n >= TTS_PER_DAY) return false;
    ttsDay.n++;
    return true;
  };
  const pickStore = () => {
    if (recitations) return recitations;
    const url = process.env.SUPABASE_PROJECT_URL;
    const key = process.env.SUPABASE_SECRET_KEY;
    return url && key && process.env.TTS_FAKE !== '1'
      ? supabaseRecitations(pool, { url, key })
      : memoryRecitations();
  };
  // Word alignment runs after the response, one recording at a time (server/alignment-queue.js).
  const alignQueue = createAlignmentQueue({
    align: (job) => align({ ...job, canCall: geminiBudget, log }),
    write: (id, voice, path, cues) => pickStore().setAlignment?.(id, voice, path, cues) ?? 0,
    log,
  });
  const ttsInflight = new Map(); // "poem:voice" -> promise, so a double tap generates once
  const ttsParse = (req) => {
    const id = Number(req.params.id);
    const voice = String(req.query.voice ?? 'Enceladus');
    return Number.isInteger(id) && id > 0 && TTS_VOICES.includes(voice) ? { id, voice } : null;
  };
  app.get('/api/v2/poems/:id/recitation', async (req, res) => {
    const q = ttsParse(req);
    if (!q) return res.status(400).json({ error: 'Bad request' });
    const { id, voice } = q;
    const url = `/api/v2/poems/${id}/recitation.m4a?voice=${voice}`;
    try {
      const store = pickStore();
      const preferred = preferredVoice(id, voice);
      const hit =
        (await store.get(id, preferred)) ??
        (preferred !== voice ? await store.get(id, voice) : null);
      // ?stored=1: a cheap lookup that never generates. The player asks first, then streams from Live on a miss.
      if (!hit && req.query.stored === '1') return res.json({ cached: false });
      const poemLines = async () => {
        const { rows } = await pool.query(
          // The reader opens excerpts by ID, including ones excluded from discovery.
          `SELECT ${contentExpr()} AS arabic FROM poems p WHERE p.id = $1`,
          [id]
        );
        return rows.length ? splitLines(rows[0].arabic) : null;
      };
      const payload = (row, lines) => {
        const cues = lines ? matchingAlignment(row.alignment, lines, row.duration) : null;
        return {
          url: row.url ?? url,
          lineStarts: cues?.lineStarts ?? row.lineStarts,
          duration: row.duration,
          ...(cues && { wordStarts: cues.wordStarts }),
        };
      };
      if (hit)
        return res.json({
          ...payload(hit, hit.alignment ? await poemLines() : null),
          cached: true,
        });
      if (!tts) return res.status(503).json({ error: 'Recitation unavailable' });
      const lines = await poemLines();
      if (!lines) return res.status(404).json({ error: 'Poem not found' });
      const k = `${id}:${voice}`;
      if (!ttsInflight.has(k)) {
        // Both takes were refused a moment ago: answer straight away, no Gemini call, no budget spent.
        if ((ttsRefused.get(k) ?? 0) > Date.now())
          return res.status(503).json({ error: 'Recitation unavailable' });
        ttsRefused.delete(k);
        if (!ttsAllowed(req.ip))
          return res.status(429).json({ error: 'Too many recitations. Try again later.' });
        ttsInflight.set(
          k,
          (async () => {
            // Two takes at most; both durations are logged, and a take that is still off is not stored.
            let out = null;
            let duration = 0;
            const expected = expectedSeconds(lines);
            for (let attempt = 1; attempt <= 2; attempt++) {
              // The first take was counted above; the retry is a Gemini call too, so it is counted (per visitor and per day).
              if (attempt === 2 && !ttsAllowed(req.ip)) {
                log.error?.('V2', `recitation ${id}:${voice}: no budget left for a retry`);
                return null;
              }
              out = await tts({ lines, voice });
              if (!out) return null;
              duration = pcmSeconds(out.pcm);
              // TTS_FAKE tones run two seconds a line, whatever the text: the guard is for real takes.
              const ok =
                !out.problem &&
                (process.env.TTS_FAKE === '1' || plausibleDuration(lines, duration));
              const note = `recitation ${id}:${voice} take ${attempt}: ${duration}s, expected about ${expected.toFixed(1)}s${ok ? '' : ` (off${out.problem ? `: ${out.problem}` : ''})`}`;
              (ok ? log.info : log.error)?.('V2', note);
              if (ok) break;
              out = null;
            }
            if (!out) {
              ttsRefused.set(k, Date.now() + TTS_NEGATIVE_TTL_MS);
              return null;
            }
            // A refused pair answers 503 "Recitation unavailable" (the client offers Try again).
            const row = {
              audio: await pcmToM4a(out.pcm),
              lineStarts: lineStartsFor(lines, duration),
              duration,
              model: out.model,
            };
            const stored = (await store.put(id, voice, row)) ?? row;
            // Align afterwards, never in the request. Only the take we just stored: if another instance won the
            // insert, its path is not the hash of our audio and its own alignment is its business.
            const mine = createHash('sha256').update(row.audio).digest('hex');
            if (!stored.path || stored.path.endsWith(`/${mine}.m4a`))
              void alignQueue.enqueue({
                poemId: id,
                voice,
                path: stored.path,
                audio: row.audio,
                lines,
                duration,
              });
            return stored;
          })().finally(() => ttsInflight.delete(k))
        );
      }
      const made = await ttsInflight.get(k);
      if (!made) return res.status(503).json({ error: 'Recitation unavailable' });
      res.json(payload(made, lines));
    } catch (e) {
      fail(res, 'recitation', e);
    }
  });
  app.get('/api/v2/poems/:id/recitation.m4a', async (req, res) => {
    const q = ttsParse(req);
    if (!q) return res.status(400).json({ error: 'Bad request' });
    try {
      const audio =
        (await await pickStore().read(q.id, preferredVoice(q.id, q.voice))) ??
        (await pickStore().read(q.id, q.voice));
      if (!audio) return res.status(404).json({ error: 'Not generated yet' });
      res.set({
        'Content-Type': 'audio/mp4',
        'Cache-Control': 'public, max-age=31536000, immutable',
      });
      res.send(audio);
    } catch (e) {
      fail(res, 'recitation.m4a', e);
    }
  });

  // ── Poets ────────────────────────────────────────────────────────────────
  const POET_SELECT = `
    SELECT po.slug, po.name AS name_ar, COALESCE(po.name_en, po.name) AS name_en, e.slug AS era_key, po.region, po.bio_en,
           po.birth_year, po.death_year, po.active_year,
           (SELECT COUNT(*)::int FROM poems p WHERE p.poet_id = po.id AND p.full_poem_id IS NULL) AS poem_count
    FROM poets po LEFT JOIN eras e ON e.id = po.era_id`;
  const poet = (r) => ({
    slug: r.slug,
    nameAr: r.name_ar,
    nameEn: r.name_en,
    eraKey: r.era_key ?? 'unknown',
    region: r.region ?? '',
    years:
      r.birth_year && r.death_year
        ? `${r.birth_year}–${r.death_year}`
        : r.death_year
          ? `d. ${r.death_year}`
          : r.active_year
            ? `fl. ${r.active_year}`
            : '',
    bio: r.bio_en?.trim() ?? '',
    poemCount: r.poem_count,
    initial: [...(r.name_ar ?? 'ش').replace(/^(ال|أبو |ابن )/, '')][0] ?? 'ش',
  });

  app.get('/api/v2/poets', async (_req, res) => {
    try {
      const { rows } = await pool.query(`${POET_SELECT} ORDER BY name_en`);
      res.json(rows.map(poet));
    } catch (e) {
      fail(res, 'poets', e);
    }
  });
  app.get('/api/v2/poets/:slug', async (req, res) => {
    try {
      const { rows } = await pool.query(`${POET_SELECT} WHERE po.slug = $1`, [req.params.slug]);
      if (!rows.length) return res.status(404).json({ error: 'Poet not found' });
      res.json(poet(rows[0]));
    } catch (e) {
      fail(res, 'poet', e);
    }
  });
  app.get('/api/v2/featured/poet', async (_req, res) => {
    try {
      const { rows } = await pool.query(`
        SELECT fp.note, po.slug FROM featured_poets fp JOIN poets po ON po.id = fp.poet_id
        WHERE fp.week_start <= CURRENT_DATE ORDER BY fp.week_start DESC LIMIT 1`);
      const slug =
        rows[0]?.slug ??
        (
          await pool.query(
            `SELECT po.slug FROM poets po ORDER BY (SELECT COUNT(*) FROM poems p WHERE p.poet_id = po.id AND p.full_poem_id IS NULL) DESC LIMIT 1`
          )
        ).rows[0]?.slug;
      const p = await pool.query(`${POET_SELECT} WHERE po.slug = $1`, [slug]);
      if (!p.rows.length) return res.status(404).json({ error: 'No poet' });
      res.json({ poet: poet(p.rows[0]), note: rows[0]?.note ?? '' });
    } catch (e) {
      fail(res, 'featured', e);
    }
  });

  // ── Explore facets ───────────────────────────────────────────────────────
  app.get('/api/v2/explore/feelings', async (_req, res) => {
    try {
      const { rows } = await pool.query(`
        SELECT v.key, v.label_en AS en, v.label_ar AS ar, COALESCE(v.explore_line, '') AS line,
               COUNT(DISTINCT p.id)::int AS poem_count, COUNT(DISTINCT p.poet_id)::int AS poet_count
        FROM category_values v JOIN category_dimensions d ON d.id = v.dimension_id
        LEFT JOIN poem_categories pc ON pc.value_id = v.id LEFT JOIN poems p ON p.id = pc.poem_id AND p.full_poem_id IS NULL
        WHERE d.key = 'mood' AND v.show_in_explore GROUP BY v.id ORDER BY v.sort_order`);
      res.json(
        rows.map((r) => ({
          key: r.key,
          en: r.en,
          ar: r.ar,
          line: r.line,
          poemCount: r.poem_count,
          poetCount: r.poet_count,
        }))
      );
    } catch (e) {
      fail(res, 'feelings', e);
    }
  });
  app.get('/api/v2/explore/eras', async (_req, res) => {
    try {
      const { rows } = await pool.query(
        `
        SELECT e.slug, e.name AS name_ar, e.name_en, e.years, e.place, e.line, e.colour,
               (SELECT COUNT(*)::int FROM poems p JOIN poets po ON po.id = p.poet_id WHERE po.era_id = e.id AND p.full_poem_id IS NULL) AS poem_count
        FROM eras e
        WHERE e.slug <> 'late'
        ORDER BY array_position($1::text[], e.slug::text) NULLS LAST, e.id`,
        [ERA_START_ORDER]
      );
      res.json(
        rows.map((r) => ({
          slug: r.slug,
          nameAr: r.name_ar,
          nameEn: r.name_en || ERA_EN[r.slug] || r.slug,
          years: r.years ?? '',
          place: r.place ?? '',
          line: r.line ?? '',
          colour: r.colour ?? '#22406E',
          poemCount: r.poem_count,
        }))
      );
    } catch (e) {
      fail(res, 'eras', e);
    }
  });
  app.get('/api/v2/explore/bands', async (_req, res) => {
    try {
      res.json(await bands());
    } catch (e) {
      fail(res, 'bands', e);
    }
  });

  // ── V3: collections, journeys, Tonight, search, doors ───────────────────
  const collection = (r) => ({
    slug: r.slug,
    kind: r.kind,
    titleEn: r.title_en,
    titleAr: r.title_ar,
    intro: r.intro,
    stepEn: r.step_label_en,
    stepAr: r.step_label_ar,
    colour: r.colour,
    pattern: r.pattern_key ?? undefined,
    poemIds: (r.poem_ids ?? []).map(String),
    themes: r.themes ?? [],
    subtitle: r.subtitle_en ?? undefined,
    subtitleAr: r.subtitle_ar ?? undefined,
  });
  const COLL_SELECT = `SELECT c.*,
    COALESCE((SELECT array_agg(cp.poem_id ORDER BY cp.position) FROM collection_poems cp WHERE cp.collection_id = c.id), '{}') AS poem_ids,
    COALESCE((SELECT array_agg(cp.theme ORDER BY cp.position) FROM collection_poems cp WHERE cp.collection_id = c.id), '{}') AS themes
    FROM collections c WHERE c.published`;

  app.get('/api/v2/collections', async (req, res) => {
    try {
      const kind = req.query.kind;
      const { rows } = await pool.query(
        `${COLL_SELECT} ${kind ? 'AND c.kind = $1' : ''} ORDER BY c.id`,
        kind ? [kind] : []
      );
      res.json(rows.map(collection));
    } catch (e) {
      fail(res, 'collections', e);
    }
  });
  app.get('/api/v2/collections/:slug', async (req, res) => {
    try {
      const { rows } = await pool.query(`${COLL_SELECT} AND c.slug = $1`, [req.params.slug]);
      if (!rows.length) return res.status(404).json({ error: 'Collection not found' });
      res.json(collection(rows[0]));
    } catch (e) {
      fail(res, 'collection', e);
    }
  });
  app.get('/api/v2/poets/:slug/appears-in', async (req, res) => {
    try {
      const { rows } = await pool.query(
        `${COLL_SELECT} AND EXISTS (SELECT 1 FROM collection_poems cp JOIN poems p ON p.id = cp.poem_id JOIN poets po ON po.id = p.poet_id WHERE cp.collection_id = c.id AND po.slug = $1) ORDER BY c.id`,
        [req.params.slug]
      );
      res.json(rows.map(collection));
    } catch (e) {
      fail(res, 'appears-in', e);
    }
  });

  // Tonight: one pick per day, the same for everyone. If none is set, pick one and keep it.
  app.get('/api/v2/tonight', async (_req, res) => {
    try {
      let { rows } = await pool.query(
        'SELECT poem_id, reason FROM featured_poems WHERE date = CURRENT_DATE'
      );
      if (!rows.length) {
        const pick = await pool.query(
          `SELECT p.id FROM poems p WHERE ${servable()} ORDER BY md5(p.id::text || CURRENT_DATE::text) LIMIT 1`
        );
        if (!pick.rows.length) return res.status(404).json({ error: 'No poem' });
        await pool.query(
          'INSERT INTO featured_poems (date, poem_id, reason) VALUES (CURRENT_DATE, $1, $2) ON CONFLICT (date) DO NOTHING',
          [pick.rows[0].id, 'Chosen for tonight from the poems readers keep coming back to.']
        );
        ({ rows } = await pool.query(
          'SELECT poem_id, reason FROM featured_poems WHERE date = CURRENT_DATE'
        ));
      }
      const poem = (await pool.query(`${POEM_SELECT()} WHERE p.id = $1`, [rows[0].poem_id]))
        .rows[0];
      const step = (
        await pool.query(
          `SELECT c.slug, c.title_en, c.step_label_en, cp.position, (SELECT COUNT(*)::int FROM collection_poems x WHERE x.collection_id = c.id) AS of
        FROM collection_poems cp JOIN collections c ON c.id = cp.collection_id WHERE c.published AND c.kind = 'journey' AND cp.poem_id = $1 ORDER BY c.id LIMIT 1`,
          [rows[0].poem_id]
        )
      ).rows[0];
      res.json({
        poem: summary(poem),
        reason: rows[0].reason,
        journeyStep: step
          ? {
              slug: step.slug,
              stepEn: step.step_label_en,
              index: step.position,
              of: step.of,
              titleEn: step.title_en,
            }
          : undefined,
      });
    } catch (e) {
      fail(res, 'tonight', e);
    }
  });

  // Search: poets, poems, lines and collections; diacritic-insensitive on Arabic.
  const NORM_SQL = (col) =>
    `translate(regexp_replace(${col}, '[\\u064B-\\u065F\\u0670\\u0640]', '', 'g'), 'أإآٱىة', 'اااايه')`;
  const normalize = (s) =>
    s
      .replace(/[ً-ٰٟـ]/g, '')
      .replace(/[أإآٱ]/g, 'ا')
      .replace(/ى/g, 'ي')
      .replace(/ة/g, 'ه')
      .trim();
  app.get('/api/v2/search', async (req, res) => {
    const q = String(req.query.q ?? '')
      .trim()
      .slice(0, 80);
    if (q.length < 2) return res.json({ poets: [], poems: [], lines: [], collections: [] });
    try {
      const like = `%${normalize(q).replace(/[%_]/g, '')}%`;
      const [poets, poems, lines, colls] = await Promise.all([
        pool.query(
          `${POET_SELECT} WHERE ${NORM_SQL('po.name')} ILIKE $1 OR po.name_en ILIKE $1 ORDER BY name_en LIMIT 8`,
          [like]
        ),
        pool.query(
          `${POEM_SELECT()} WHERE ${servable()} AND (${NORM_SQL('p.title')} ILIKE $1 OR p.title_en ILIKE $1) ORDER BY p.id LIMIT 12`,
          [like]
        ),
        pool.query(
          `${POEM_SELECT()} WHERE ${servable()} AND ${NORM_SQL(contentExpr())} ILIKE $1 ORDER BY p.id LIMIT 12`,
          [like]
        ),
        pool.query(
          `${COLL_SELECT} AND (c.title_en ILIKE $1 OR ${NORM_SQL('c.title_ar')} ILIKE $1) LIMIT 6`,
          [like]
        ),
      ]);
      const needle = normalize(q);
      const lineHits = lines.rows.flatMap((r) =>
        splitLines(r.arabic)
          .map((l, i) => ({ l, i, r }))
          .filter(({ l }) => normalize(l).includes(needle))
          .slice(0, 2)
          .map(({ l, i, r }) => ({ poem: summary(r), line: l, lineIndex: i }))
      );
      const out = {
        poets: poets.rows.map(poet),
        poems: poems.rows.map(summary),
        lines: lineHits,
        collections: colls.rows.map(collection),
      };
      if (!out.poets.length && !out.poems.length && !out.lines.length && !out.collections.length) {
        const [np, nf] = await Promise.all([
          pool.query(`${POET_SELECT} ORDER BY poem_count DESC LIMIT 3`),
          pool.query(
            `SELECT v.key, v.label_en AS en, v.label_ar AS ar, COALESCE(v.explore_line, '') AS line FROM category_values v JOIN category_dimensions d ON d.id = v.dimension_id WHERE d.key = 'mood' AND v.show_in_explore ORDER BY v.sort_order LIMIT 3`
          ),
        ]);
        out.nearest = {
          poets: np.rows.map(poet),
          feelings: nf.rows.map((r) => ({ ...r, poemCount: 0, poetCount: 0 })),
        };
      }
      res.json(out);
    } catch (e) {
      fail(res, 'search', e);
    }
  });

  // The guide's doors: three poems of different kinds, with a catalog-backed connection.
  async function doors(id, steer = parseSteer()) {
    const [meQ, b] = await Promise.all([
      pool.query(`${POEM_SELECT(true)} WHERE p.id = $1`, [id]),
      bands(),
    ]);
    const me = meQ.rows[0];
    if (!me) return [];
    const mood = me.mood_label ?? me.mood_primary;
    // Related poems and a few from anywhere, each in a daily order.
    const daily = `md5(p.id::text || CURRENT_DATE::text)`;
    const [near, anywhere, full, images] = await Promise.all([
      pool.query(
        `${POEM_SELECT()} WHERE ${servable()} AND p.id <> $1
           AND (p.mood_primary = $2 OR p.poet_id = $3) ORDER BY ${daily} LIMIT 200`,
        [id, me.mood_primary, me.poet_id]
      ),
      pool.query(
        `${POEM_SELECT()} WHERE ${servable()} AND p.id <> $1 AND p.poet_id <> $2 ORDER BY ${daily} LIMIT 24`,
        [id, me.poet_id]
      ),
      me.full_poem_id ? pool.query(`${POEM_SELECT()} WHERE p.id = $1`, [me.full_poem_id]) : null,
      me.mood_primary && me.motif_keys.length
        ? pool.query(
            `${POEM_SELECT(true)} WHERE ${servable()} AND p.id <> $1 AND p.poet_id <> $2
               AND p.mood_primary <> $3
               AND EXISTS (SELECT 1 FROM (${MOTIF_TAGS}) tags WHERE tags.key = ANY($4::text[]))
               ORDER BY ${daily} LIMIT 200`,
            [id, me.poet_id, me.mood_primary, me.motif_keys]
          )
        : null,
    ]);
    // Best fit for the reader's settings first; ties keep the daily order.
    const fit = (rows) => byFit(rows, steer, (x) => bandOf(x, b));
    const chosen = chooseDoors(
      me,
      doorPools(me, fit(near.rows), fit(anywhere.rows), full?.rows[0], fit(images?.rows ?? []))
    );
    const recommendations = wordDoors(chosen, me, mood).map(({ row, ...copy }) => ({
      poem: summary(row),
      ...copy,
    }));
    return uniqueHooks(recommendations);
  }
  app.get('/api/v2/poems/:id/doors', async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'Bad request' });
    try {
      res.json(await doors(id, parseSteer(req.query)));
    } catch (e) {
      fail(res, 'doors', e);
    }
  });

  app.get('/api/dev/events', (_req, res) => {
    if (process.env.ENABLE_DEV_LAB !== 'true' && process.env.NODE_ENV === 'production')
      return res.status(404).json({ error: 'Not found' });
    res.json(recentEvents.slice(0, 100));
  });

  return { alignQueue };
}
