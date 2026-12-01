/* global process, Buffer */
import * as Sentry from '@sentry/node';
import dotenv from 'dotenv';
dotenv.config();

// Initialize Sentry BEFORE all other imports per official guidance
if (process.env.SENTRY_DSN) {
  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    environment: process.env.NODE_ENV || 'development',
    release: process.env.SENTRY_RELEASE || undefined,
    sendDefaultPii: true,
    tracesSampleRate: process.env.NODE_ENV === 'production' ? 0.2 : 1.0,
    includeLocalVariables: true,
  });
}

import express from 'express';
import pg from 'pg';
import cors from 'cors';
import helmet from 'helmet';
import { query, param, body, validationResult } from 'express-validator';
import crypto from 'crypto';
import rateLimit from 'express-rate-limit';
import { fileURLToPath } from 'url';
import { resolve } from 'path';
import { existsSync, readFileSync } from 'fs';
import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { promisify } from 'node:util';
import WebSocket from 'ws';
import { buildLiveWordTimings } from './src/utils/liveWordTiming.js';
import { resolveProfile, curationSql } from './curation.js';
import {
  registerRedesign2,
  devEventsMiddleware,
  geminiText,
  geminiTts,
  splitLines,
} from './server/redesign2.js';
import { startAlignmentSweeper } from './server/alignment-queue.js';

const { Pool } = pg;
const app = express();
// The lab is a development-only page. Loading it lazily prevents a missing file —
// or a non-file import URL under the test runner — from blocking server startup.
let _labHtml = null;
const loadLabHtml = () => {
  if (_labHtml === null) {
    try {
      _labHtml = readFileSync(fileURLToPath(new URL('tts-lab.html', import.meta.url)), 'utf8');
    } catch {
      _labHtml = '';
    }
  }
  return _labHtml;
};

let _enjoyabilityHtml = null;
const loadEnjoyabilityHtml = () => {
  if (_enjoyabilityHtml === null) {
    try {
      _enjoyabilityHtml = readFileSync(
        fileURLToPath(new URL('enjoyability-lab.html', import.meta.url)),
        'utf8'
      );
    } catch {
      _enjoyabilityHtml = '';
    }
  }
  return _enjoyabilityHtml;
};
const PORT = process.env.PORT || 3001;
const LOG_ENABLED = process.env.LOG_ENABLED !== 'false'; // on by default
const LOG_DEBUG = process.env.LOG_DEBUG === 'true'; // verbose DB debug, off by default

// ── Serving filters (tune what poems are returned by API) ──
const SERVING = {
  minQualityScore: 75, // Only serve poems with quality_score >= this value
  maxVerseLines: 24, // Only serve poems with <= this many verse lines (delimited by *)
};

// Structured logger — captured by Render/Vercel logs
const log = {
  info: (label, msg, data) =>
    LOG_ENABLED && console.log(`[${label}]`, msg, data !== undefined ? data : ''),
  error: (label, msg, data) => console.error(`[${label}]`, msg, data !== undefined ? data : ''),
  debug: (label, msg, data) =>
    LOG_DEBUG && console.log(`[${label}:debug]`, msg, data !== undefined ? data : ''),
};

// PostgreSQL connection pool
// Supports both DATABASE_URL (Supabase/Render) and individual env vars (local dev)
// SSL is required by Supabase and Render but is not offered by a stock local
// Postgres, which drops the handshake with "The server does not support SSL
// connections". Forcing it unconditionally meant DATABASE_URL — the variable the
// README tells you to set — could not point at a local database at all: the
// server booted, logged one line, and then served nothing. Decide from the host.
function wantsSsl(connectionString) {
  try {
    const { hostname, searchParams } = new URL(connectionString);
    if (searchParams.get('sslmode') === 'disable') return false;
    return !['localhost', '127.0.0.1', '::1', '[::1]'].includes(hostname);
  } catch {
    return true; // unparseable: keep the safe, production-shaped default
  }
}

const pool = new Pool(
  process.env.DATABASE_URL
    ? {
        connectionString: process.env.DATABASE_URL,
        ...(wantsSsl(process.env.DATABASE_URL)
          ? { ssl: { rejectUnauthorized: false } } // Required for Supabase/Render
          : {}),
        query_timeout: 5000, // 5 seconds
        connectionTimeoutMillis: 5000,
        idleTimeoutMillis: 30000,
      }
    : {
        user: process.env.PGUSER || process.env.USER,
        host: process.env.PGHOST || 'localhost',
        database: process.env.PGDATABASE || 'qafiyah',
        password: process.env.PGPASSWORD || '',
        port: process.env.PGPORT || 5432,
        query_timeout: 5000, // 5 seconds
        connectionTimeoutMillis: 5000,
        idleTimeoutMillis: 30000,
      }
);

// Check if diacritized_content column exists (graceful pre-migration fallback)
let hasDiacritizedColumn = false;
async function checkDiacritizedColumn() {
  try {
    const result = await pool.query(
      "SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'poems' AND column_name = 'diacritized_content' LIMIT 1"
    );
    hasDiacritizedColumn = result.rows.length > 0;
    log.info(
      'DB',
      `Diacritized column: ${hasDiacritizedColumn ? 'available' : 'not found (using raw content)'}`
    );
  } catch {
    hasDiacritizedColumn = false;
  }
}

// Check if quality_score column exists (graceful pre-migration fallback)
let hasQualityScore = false;
async function checkQualityScoreColumn() {
  try {
    const result = await pool.query(
      "SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'poems' AND column_name = 'quality_score' LIMIT 1"
    );
    hasQualityScore = result.rows.length > 0;
    log.info(
      'DB',
      `Quality score column: ${hasQualityScore ? 'available' : 'not found (serving all poems)'}`
    );
  } catch {
    hasQualityScore = false;
  }
}

// Check if translation cache columns exist (graceful pre-migration fallback)
let hasTranslationColumns = false;
async function checkTranslationColumns() {
  try {
    const result = await pool.query(
      "SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'poems' AND column_name = 'cached_translation' LIMIT 1"
    );
    hasTranslationColumns = result.rows.length > 0;
    log.info(
      'DB',
      `Translation cache columns: ${hasTranslationColumns ? 'available' : 'not found'}`
    );
  } catch {
    hasTranslationColumns = false;
  }
}

// Check if poem_events table exists (graceful pre-migration fallback)
let hasPoemEventsTable = false;
async function checkPoemEventsTable() {
  try {
    const result = await pool.query(
      "SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'poem_events' LIMIT 1"
    );
    hasPoemEventsTable = result.rows.length > 0;
    log.info('DB', `Poem events table: ${hasPoemEventsTable ? 'available' : 'not found'}`);
  } catch {
    hasPoemEventsTable = false;
  }
}

// Check if poets.name_en column exists (graceful pre-migration fallback)
let hasPoetNameEn = false;
async function checkPoetNameEnColumn() {
  try {
    const result = await pool.query(
      "SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'poets' AND column_name = 'name_en' LIMIT 1"
    );
    hasPoetNameEn = result.rows.length > 0;
    log.info(
      'DB',
      `Poet name_en column: ${hasPoetNameEn ? 'available' : 'not found (using Arabic only)'}`
    );
  } catch {
    hasPoetNameEn = false;
  }
}

// Check if poems.title_en column exists (graceful pre-migration fallback)
let hasTitleEn = false;
async function checkTitleEnColumn() {
  try {
    const result = await pool.query(
      "SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'poems' AND column_name = 'title_en' LIMIT 1"
    );
    hasTitleEn = result.rows.length > 0;
    log.info('DB', `Poem title_en column: ${hasTitleEn ? 'available' : 'not found'}`);
  } catch {
    hasTitleEn = false;
  }
}

// Check if the categorization layer exists (graceful pre-migration fallback).
// Gates the /api/categories and /api/poems/by-category endpoints.
let hasCategorization = false;
// The set of dimension keys is read from the DB at startup (NOT hardcoded), so
// adding a brand-new dimension row (e.g. 'form') makes it filterable in
// /api/poems/by-category with zero further code changes.
let categorizationDimensions = [];
async function checkCategorizationSupport() {
  try {
    const result = await pool.query(
      "SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'poem_categories' LIMIT 1"
    );
    hasCategorization = result.rows.length > 0;
    log.info('DB', `Categorization layer: ${hasCategorization ? 'available' : 'not found'}`);
    if (hasCategorization) {
      const dimResult = await pool.query(
        'SELECT key FROM category_dimensions ORDER BY sort_order, id'
      );
      categorizationDimensions = dimResult.rows.map((r) => r.key);
      log.info(
        'DB',
        `Categorization dimensions: ${categorizationDimensions.join(', ') || '(none)'}`
      );
      scheduleTaxonomyWarmUp();
    } else {
      categorizationDimensions = [];
    }
  } catch {
    hasCategorization = false;
    categorizationDimensions = [];
  }
}

// Helper: returns extra SELECT for English poet name (empty string when column doesn't exist)
function poetNameEnExpr() {
  return hasPoetNameEn ? ', po.name_en as poet_en' : '';
}

// Helper: returns extra SELECT for English title (empty string when column doesn't exist)
function titleEnExpr() {
  return hasTitleEn ? ', p.title_en' : '';
}

/**
 * Extra SELECT columns carrying a poem's own categorization.
 *
 * Empty string before the categorization migration, exactly like the other
 * capability-gated fragments — every column here ships in the SAME migration
 * that creates `poem_categories`, which is what `hasCategorization` tests, so
 * one gate covers all of them.
 *
 * Why this exists as a shared fragment rather than staying inline in
 * /api/poems/by-category: a poem's facets are a fact about the poem, not about
 * the query that found it. Reaching a poem by deep link, by random, by poet, or
 * by search used to strip them, so the same poem was categorized or not
 * depending on how you arrived — which made the category viewer in the draw
 * inspector blank on every route except the scored feed.
 */
function categorizationSelectExpr() {
  return hasCategorization
    ? `,
        p.mood_primary,
        p.emotional_intensity,
        p.accessibility_score,
        p.accessibility_factors,
        p.categories AS categories_json,
        po.era_id AS era_id,
        p.century AS century,
        (SELECT MAX(pc.confidence) FROM poem_categories pc WHERE pc.poem_id = p.id) AS confidence`
    : '';
}

/**
 * Copy the categorization columns onto a formatted poem, when present.
 *
 * Every field is conditional because an uncategorized poem is normal: the
 * corpus is only partly classified, so `categories` being absent has to mean
 * "not classified yet" rather than serialising a wall of nulls that reads like
 * a classification of nothing.
 */
function attachCategorization(formatted, poem) {
  if (poem.mood_primary != null) formatted.moodPrimary = poem.mood_primary;
  if (poem.emotional_intensity != null) formatted.emotionalIntensity = poem.emotional_intensity;
  if (poem.accessibility_score != null) formatted.accessibilityScore = poem.accessibility_score;
  if (poem.accessibility_factors != null)
    formatted.accessibilityFactors = poem.accessibility_factors;
  if (poem.categories_json) formatted.categories = poem.categories_json;
  if (poem.era_id != null) formatted.eraId = poem.era_id;
  if (poem.century != null) formatted.century = poem.century;
  if (poem.confidence != null) formatted.confidence = poem.confidence;
  return formatted;
}

// Helper: formats a raw DB poem row into the frontend response structure
function formatPoem(poem) {
  return {
    id: poem.id,
    poet: poem.poet_en || poem.poet, // English name (falls back to Arabic if name_en missing)
    poetArabic: poem.poet, // Always Arabic
    title: poem.title_en || poem.title, // English title (falls back to Arabic if title_en missing)
    titleArabic: poem.title, // Always Arabic
    arabic: poem.arabic,
    english: '',
    tags: [poem.theme],
  };
}

// Helper: returns the SQL expression for poem content based on column availability
function poemContentExpr() {
  return hasDiacritizedColumn ? 'COALESCE(p.diacritized_content, p.content)' : 'p.content';
}

// Helper: returns SQL WHERE clause fragments for serving filters (empty string when quality column doesn't exist)
function servingFilters({ useLengthLimit = true } = {}) {
  const clauses = [];
  if (hasQualityScore && SERVING.minQualityScore) {
    clauses.push(`p.quality_score >= ${SERVING.minQualityScore}`);
  }
  if (useLengthLimit && SERVING.maxVerseLines) {
    clauses.push(
      `array_length(string_to_array(${poemContentExpr()}, '*'), 1) <= ${SERVING.maxVerseLines}`
    );
  }
  return clauses.length ? 'AND ' + clauses.join(' AND ') : '';
}

/**
 * A CTE holding the ids of every SERVABLE poem, for the aggregate queries.
 *
 * The serving predicate is cheap on a single-row lookup and expensive in bulk:
 * the verse-line test is `array_length(string_to_array(content, '*'), 1)`, so
 * inlining it into an aggregate re-splits the full text of a poem once per
 * joined row. Applied that way across `poem_categories` it took /api/categories
 * from ~600ms to a statement timeout.
 *
 * Evaluating it ONCE into an id set and joining against that keeps the same
 * semantics — it is the identical predicate — at a fraction of the cost.
 * `MATERIALIZED` is explicit because Postgres 12+ will otherwise inline a
 * single-use CTE and undo exactly the thing this exists to do.
 */
function servableCte() {
  const qf = servingFilters();
  return `servable AS MATERIALIZED (
      SELECT p.id FROM poems p WHERE TRUE ${qf}
    )`;
}

/**
 * Build the categorization WHERE clauses shared by /api/poems/by-category and
 * the scoped counts on /api/categories.
 *
 * ONE implementation on purpose. /api/categories now answers "how many poems
 * match what you have chosen so far", and the onboarding flow shows that number
 * next to a feed drawn from by-category. If the two endpoints parsed the same
 * query params even slightly differently the number would be a lie about the
 * feed, and the difference would be invisible until someone counted by hand.
 *
 * Every clause is tagged with the answer GROUP it came from ('family', a
 * dimension key, 'era', 'difficulty', 'intensity', 'poet') so a caller can ask
 * for the set without one group — which is what faceted counts require. On the
 * mood step, each mood's count must be scoped by the family already chosen but
 * NOT by the moods currently selected; scoping a facet by itself makes every
 * other option in the step read 0 the moment you pick one.
 *
 * @param {Object} query   req.query
 * @param {Object} [opts]
 * @param {string} [opts.skipGroup] group to leave out
 * @param {Array}  [opts.params] existing bind params to append to
 * @returns {{clauses:string[], params:Array, groups:string[]}}
 */
function buildCategoryFilters(query = {}, opts = {}) {
  const { skipGroup = null, params = [] } = opts;
  const clauses = [];
  const groups = new Set();
  const takeGroup = (group) => {
    if (group === skipGroup) return false;
    groups.add(group);
    return true;
  };

  // Dimension filters via EXISTS against the normalized join. The dimension set
  // is READ FROM the DB (categorizationDimensions, populated at startup), so a
  // new dimension row becomes filterable with no code change here.
  for (const dim of categorizationDimensions) {
    const raw = query[dim];
    if (!raw) continue;
    const values = (Array.isArray(raw) ? raw : [raw])
      .flatMap((s) => String(s).split(','))
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 20);
    if (values.length === 0) continue;
    if (!takeGroup(dim)) continue;
    // Per-dimension combine mode: `${dim}Mode=and` requires the poem to carry
    // ALL selected values (one EXISTS each); default `or` matches ANY.
    const andMode = String(query[`${dim}Mode`] || 'or').toLowerCase() === 'and';
    if (andMode) {
      for (const v of values) {
        params.push(dim);
        const dimIdx = params.length;
        params.push(v);
        clauses.push(`EXISTS (
        SELECT 1 FROM poem_categories pc
        JOIN category_values cv ON pc.value_id = cv.id
        JOIN category_dimensions cd ON cv.dimension_id = cd.id
        WHERE pc.poem_id = p.id AND cd.key = $${dimIdx} AND cv.key = $${params.length}
      )`);
      }
    } else {
      params.push(dim);
      const dimIdx = params.length;
      params.push(values);
      clauses.push(`EXISTS (
        SELECT 1 FROM poem_categories pc
        JOIN category_values cv ON pc.value_id = cv.id
        JOIN category_dimensions cd ON cv.dimension_id = cd.id
        WHERE pc.poem_id = p.id AND cd.key = $${dimIdx} AND cv.key = ANY($${params.length})
      )`);
    }
  }

  // Family filter: match poems having ANY value that belongs to the family
  // (cross-dimension OR), mirroring the EXISTS style above.
  const familyRaw = query.family;
  if (familyRaw) {
    const family = String(familyRaw).trim();
    if (family && takeGroup('family')) {
      params.push(family);
      clauses.push(`EXISTS (
        SELECT 1 FROM poem_categories pc
        JOIN category_values cv ON pc.value_id = cv.id
        JOIN category_families cf ON cv.family_id = cf.id
        WHERE pc.poem_id = p.id AND cf.key = $${params.length}
      )`);
    }
  }

  // Poet passthrough: exact name or slug (mirrors /api/poems/by-poet, which
  // matches po.name; poets also carry a UUID slug for deep links).
  const poetRaw = query.poet;
  if (poetRaw) {
    const poet = String(poetRaw).trim();
    if (poet && poet !== 'All' && takeGroup('poet')) {
      params.push(poet);
      clauses.push(`(po.name = $${params.length} OR po.slug = $${params.length})`);
    }
  }

  // Era passthrough: numeric era id filters po.era_id directly; a non-numeric
  // value is resolved via eras.name (era is a poet-level facet — poems has no
  // era column — and po is already joined by both callers).
  const eraRaw = query.era;
  if (eraRaw != null && String(eraRaw).trim() !== '' && takeGroup('era')) {
    const era = String(eraRaw).trim();
    const eraId = parseInt(era, 10);
    if (Number.isInteger(eraId) && String(eraId) === era) {
      params.push(eraId);
      clauses.push(`po.era_id = $${params.length}`);
    } else {
      params.push(era);
      clauses.push(`po.era_id = (SELECT id FROM eras WHERE name = $${params.length})`);
    }
  }

  // Century, exact and range. `poems.century` is a representative century
  // derived 1:1 from the poet's era (categorization/config.py ERA_CENTURY), and
  // the late/modern eras are deliberately left NULL because they span too many
  // centuries to pin to one. Those poems are ~25% of the corpus, so silently
  // dropping them from every dated band would hide a quarter of the library.
  // `includeUndated=1` keeps them eligible alongside the range; the undated band
  // itself is expressed as `undated=1`.
  const centuryRaw = query.century;
  const century = parseInt(centuryRaw, 10);
  const centuryFrom = parseInt(query.centuryFrom, 10);
  const centuryTo = parseInt(query.centuryTo, 10);
  const includeUndated = /^(1|true|yes)$/i.test(String(query.includeUndated ?? ''));
  const undatedOnly = /^(1|true|yes)$/i.test(String(query.undated ?? ''));
  const wantsCentury =
    undatedOnly ||
    Number.isInteger(centuryFrom) ||
    Number.isInteger(centuryTo) ||
    (centuryRaw != null && String(centuryRaw).trim() !== '' && Number.isInteger(century));
  if (wantsCentury && takeGroup('century')) {
    if (undatedOnly) {
      clauses.push(`p.century IS NULL`);
    } else if (Number.isInteger(centuryFrom) || Number.isInteger(centuryTo)) {
      const rangeParts = [];
      if (Number.isInteger(centuryFrom)) {
        params.push(centuryFrom);
        rangeParts.push(`p.century >= $${params.length}`);
      }
      if (Number.isInteger(centuryTo)) {
        params.push(centuryTo);
        rangeParts.push(`p.century <= $${params.length}`);
      }
      const range = rangeParts.join(' AND ');
      clauses.push(includeUndated ? `((${range}) OR p.century IS NULL)` : `(${range})`);
    } else {
      params.push(century);
      clauses.push(`p.century = $${params.length}`);
    }
  }

  // Intensity range (0-100) and difficulty/accessibility range (0-10). Each
  // bound is independent so the UI can express a min, a max, or both.
  const minIntensity = parseInt(query.minIntensity, 10);
  const maxIntensity = parseInt(query.maxIntensity, 10);
  if (
    (Number.isInteger(minIntensity) || Number.isInteger(maxIntensity)) &&
    takeGroup('intensity')
  ) {
    if (Number.isInteger(minIntensity)) {
      params.push(Math.max(0, Math.min(100, minIntensity)));
      clauses.push(`p.emotional_intensity >= $${params.length}`);
    }
    if (Number.isInteger(maxIntensity)) {
      params.push(Math.max(0, Math.min(100, maxIntensity)));
      clauses.push(`p.emotional_intensity <= $${params.length}`);
    }
  }

  const minAccessibility = parseFloat(query.minAccessibility);
  const maxAccessibility = parseFloat(query.maxAccessibility);
  if (
    (Number.isFinite(minAccessibility) || Number.isFinite(maxAccessibility)) &&
    takeGroup('difficulty')
  ) {
    if (Number.isFinite(minAccessibility)) {
      params.push(Math.max(0, Math.min(10, minAccessibility)));
      clauses.push(`p.accessibility_score >= $${params.length}`);
    }
    if (Number.isFinite(maxAccessibility)) {
      params.push(Math.max(0, Math.min(10, maxAccessibility)));
      clauses.push(`p.accessibility_score <= $${params.length}`);
    }
  }

  return { clauses, params, groups: [...groups] };
}

/**
 * Per-facet poem counts SCOPED by the answers a reader has already given, plus
 * the running totals the onboarding flow shows.
 *
 * Returns `null` when the caller sent no filter params at all, which is how the
 * unscoped /api/categories payload stays exactly what it always was.
 *
 * ## Why each facet skips its own group
 *
 * These are faceted counts, not filtered counts. On the mood step the reader has
 * already chosen a family, and each mood chip should read "poems in your family
 * carrying this mood". If the currently-selected moods were also applied, every
 * OTHER mood on the screen would drop to 0 the instant the first one was picked,
 * because a poem carrying `amorous` mostly does not also carry `defiance`. So
 * each dimension is counted against the scope MINUS its own selection; the same
 * applies to families, to the century range, and to the accessibility range.
 *
 * ## Why serving filters are applied
 *
 * The number is shown next to a feed. The feed can only ever draw poems that
 * pass the quality/length gate (~4,767 of 9,073), so counting the ones it cannot
 * serve would overstate every figure by roughly 2x. `servable` is returned
 * alongside so the client can render the count as a share of what is reachable
 * rather than as a bare number with no denominator.
 *
 * @param {Object} query req.query
 * @returns {Promise<Object|null>}
 */
async function scopedCategoryCounts(query = {}) {
  const probe = buildCategoryFilters(query);
  if (!probe.clauses.length) return null;

  // Every count below joins the `servable` id set rather than inlining the
  // serving predicate — see servableCte() for why that distinction is the
  // difference between ~600ms and a statement timeout.
  const cte = servableCte();

  /** WHERE + params for the scope with one answer group left out. */
  const scoped = (skipGroup) => {
    const built = buildCategoryFilters(query, { skipGroup });
    return {
      where: built.clauses.length ? `WHERE ${built.clauses.join(' AND ')}` : '',
      params: built.params,
    };
  };

  // One query per facet group, in parallel. `p`/`po` are aliased identically to
  // by-category so the clauses buildCategoryFilters emits drop straight in.
  const dimJobs = categorizationDimensions.map(async (dim) => {
    const { where, params } = scoped(dim);
    const r = await pool.query(
      `WITH ${cte}
       SELECT cv.key AS value, COUNT(DISTINCT p.id)::int AS poem_count
         FROM poems p
         JOIN servable sv ON sv.id = p.id
         JOIN poets po ON p.poet_id = po.id
         JOIN poem_categories pc ON pc.poem_id = p.id
         JOIN category_values cv ON pc.value_id = cv.id
         JOIN category_dimensions cd ON cv.dimension_id = cd.id
        ${where ? where + ' AND' : 'WHERE'} cd.key = $${params.length + 1}
        GROUP BY cv.key`,
      [...params, dim]
    );
    return [dim, Object.fromEntries(r.rows.map((x) => [x.value, x.poem_count]))];
  });

  const famJob = (async () => {
    const { where, params } = scoped('family');
    const r = await pool.query(
      `WITH ${cte}
       SELECT cf.key AS family, COUNT(DISTINCT p.id)::int AS poem_count
         FROM poems p
         JOIN servable sv ON sv.id = p.id
         JOIN poets po ON p.poet_id = po.id
         JOIN poem_categories pc ON pc.poem_id = p.id
         JOIN category_values cv ON pc.value_id = cv.id
         JOIN category_families cf ON cv.family_id = cf.id
        ${where}
        GROUP BY cf.key`,
      params
    );
    return Object.fromEntries(r.rows.map((x) => [x.family, x.poem_count]));
  })();

  const eraJob = (async () => {
    const { where, params } = scoped('century');
    const r = await pool.query(
      `WITH ${cte}
       SELECT p.century AS century, COUNT(*)::int AS poem_count
         FROM poems p
         JOIN servable sv ON sv.id = p.id
         JOIN poets po ON p.poet_id = po.id
        ${where}
        GROUP BY p.century ORDER BY p.century NULLS LAST`,
      params
    );
    return r.rows;
  })();

  const accJob = (async () => {
    const { where, params } = scoped('difficulty');
    const r = await pool.query(
      `WITH ${cte}
       SELECT width_bucket(p.accessibility_score, 0, 10, 20) AS bucket,
              COUNT(*)::int AS poem_count
         FROM poems p
         JOIN servable sv ON sv.id = p.id
         JOIN poets po ON p.poet_id = po.id
        ${where ? where + ' AND' : 'WHERE'} p.accessibility_score IS NOT NULL
        GROUP BY bucket ORDER BY bucket`,
      params
    );
    return r.rows.map((x) => ({
      min: (x.bucket - 1) / 2,
      max: x.bucket / 2,
      poem_count: x.poem_count,
    }));
  })();

  // total — every answer ANDed. This is the honest "match all your choices"
  // number, and under scoring it is explicitly NOT a promise about the feed:
  // the feed draws from a graded set, so a poem outside this count can still
  // appear. The client labels it accordingly.
  const totalJob = (async () => {
    const { where, params } = scoped(null);
    const r = await pool.query(
      `WITH ${cte}
       SELECT COUNT(*)::int AS n FROM poems p
        JOIN servable sv ON sv.id = p.id
        JOIN poets po ON p.poet_id = po.id ${where}`,
      params
    );
    return r.rows[0]?.n ?? 0;
  })();

  // totalAny — the answers ORed. The other end of the range the feed actually
  // works over: a poem matching one thing the reader said is a real candidate,
  // just a lower-scoring one. Showing both numbers is what makes the graded
  // behaviour legible instead of looking like a broken filter.
  const anyJob = (async () => {
    const params = [];
    const perGroup = [];
    for (const g of probe.groups) {
      // buildCategoryFilters skips ONE group; isolating a single group instead
      // means stripping every OTHER group's params out of a copy of the query.
      const sub = { ...query };
      for (const other of probe.groups) if (other !== g) removeGroupParams(sub, other);
      const built = buildCategoryFilters(sub, { params });
      if (built.clauses.length) perGroup.push(`(${built.clauses.join(' AND ')})`);
    }
    if (!perGroup.length) return 0;
    const r = await pool.query(
      `WITH ${cte}
       SELECT COUNT(*)::int AS n FROM poems p
        JOIN servable sv ON sv.id = p.id
        JOIN poets po ON p.poet_id = po.id
        WHERE (${perGroup.join(' OR ')})`,
      params
    );
    return r.rows[0]?.n ?? 0;
  })();

  const servableJob = (async () => {
    const r = await pool.query(`WITH ${cte} SELECT COUNT(*)::int AS n FROM servable`);
    return r.rows[0]?.n ?? 0;
  })();

  const [dimEntries, families, eras, accessibility, total, totalAny, servable] = await Promise.all([
    Promise.all(dimJobs),
    famJob,
    eraJob,
    accJob,
    totalJob,
    anyJob,
    servableJob,
  ]);

  return {
    applied: probe.groups,
    total,
    totalAny,
    servable,
    dimensions: Object.fromEntries(dimEntries),
    families,
    eras,
    accessibility,
  };
}

/** Strip every query param belonging to one answer group (used by totalAny). */
function removeGroupParams(obj, group) {
  const byGroup = {
    family: ['family'],
    poet: ['poet'],
    era: ['era'],
    century: ['century', 'centuryFrom', 'centuryTo', 'includeUndated', 'undated'],
    intensity: ['minIntensity', 'maxIntensity'],
    difficulty: ['minAccessibility', 'maxAccessibility'],
  };
  const keys = byGroup[group] || [group, `${group}Mode`];
  for (const k of keys) delete obj[k];
}

// Helper: returns extra SELECT columns for translation cache (empty string when columns don't exist)
function translationSelectExpr() {
  return hasTranslationColumns
    ? ', p.cached_translation, p.cached_explanation, p.cached_author_bio'
    : '';
}

// Test database connection, then detect which optional columns/tables exist.
//
// `capabilitiesReady` resolves once every check above has settled. Nothing in
// the request path awaits it — the flags default to false and each endpoint
// degrades gracefully — but a test running against a REAL database has to know
// when detection finished, otherwise it races the very flags it is asserting on
// and passes or fails by timing. Exported via __test.ready.
let markCapabilitiesReady;
const capabilitiesReady = new Promise((resolve) => {
  markCapabilitiesReady = resolve;
});

pool.query('SELECT NOW()', (err, res) => {
  if (err) {
    log.error('DB', 'Failed to connect to PostgreSQL', err.message);
    markCapabilitiesReady();
  } else {
    log.info('DB', `Connected to PostgreSQL at ${res.rows[0].now}`);
    Promise.all([
      checkDiacritizedColumn(),
      checkQualityScoreColumn(),
      checkTranslationColumns(),
      checkPoetNameEnColumn(),
      checkTitleEnColumn(),
      checkPoemEventsTable(),
      checkCategorizationSupport(),
    ]).then(markCapabilitiesReady, markCapabilitiesReady);
  }
});

// Middleware
app.use(helmet());
app.use(
  cors({
    origin: function (origin, callback) {
      // Allow requests with no origin (mobile apps, curl, server-to-server)
      if (!origin) return callback(null, true);
      const allowed = [
        'http://localhost:5173',
        'http://localhost:5174',
        'http://localhost:3001',
        'http://localhost:8080',
        'https://poetry-bil-araby.vercel.app',
      ];
      const localDev =
        process.env.NODE_ENV !== 'production' &&
        /^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(origin);
      // Allow Vercel preview deployments (poetry-bil-araby-*.vercel.app)
      if (
        localDev ||
        allowed.includes(origin) ||
        /^https:\/\/poetry-bil-araby[a-z0-9-]*\.vercel\.app$/.test(origin)
      ) {
        return callback(null, true);
      }
      callback(new Error('CORS: origin not allowed'));
    },
    methods: ['GET', 'POST', 'PATCH', 'DELETE'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-API-Key', 'sentry-trace', 'baggage'],
  })
);
app.post('/api/bug-reports', express.json({ limit: '1mb' }));
app.use(express.json());
app.use('/api', devEventsMiddleware); // ReDesign2 developer panel timeline
// Larger body limit only for AI proxy endpoints
app.use('/api/ai', express.json({ limit: '10mb' }));
app.use(
  '/api/',
  // API_RATE_LIMIT_PER_MIN lets local test runs (many parallel browser sessions
  // from one address) raise the limit; production keeps the default of 100.
  rateLimit({
    windowMs: 60_000,
    max: Number(process.env.API_RATE_LIMIT_PER_MIN) || 100,
    standardHeaders: true,
    legacyHeaders: false,
  })
);

// API key authentication middleware for protected endpoints
const requireApiKey = (req, res, next) => {
  const apiKey = req.headers['x-api-key'];
  if (!process.env.API_SECRET_KEY) {
    // If no API key is configured, skip auth (development mode)
    return next();
  }
  if (!apiKey) {
    return res.status(401).json({ error: 'Unauthorized: Missing API key' });
  }
  // Timing-safe comparison to prevent timing attacks
  const expected = Buffer.from(process.env.API_SECRET_KEY);
  const provided = Buffer.from(apiKey);
  if (expected.length !== provided.length || !crypto.timingSafeEqual(expected, provided)) {
    return res.status(401).json({ error: 'Unauthorized: Invalid API key' });
  }
  next();
};

// Request logging middleware
app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () => {
    const duration = Date.now() - start;
    log.info('HTTP', `${req.method} ${req.originalUrl} ${res.statusCode} ${duration}ms`);
  });
  next();
});

// Validation helper
const validate = (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    log.info(
      'Validation',
      `Invalid request: ${req.path}`,
      errors.array().map((e) => e.msg)
    );
    if (process.env.NODE_ENV === 'production') {
      return res.status(400).json({ error: 'Invalid request parameters' });
    }
    return res
      .status(400)
      .json({ error: 'Invalid request parameters', details: errors.array().map((e) => e.msg) });
  }
  next();
};

// Lightweight health check (no DB query — fast enough for Render's deploy probe).
// `commit` exposes the deployed git SHA (Render sets RENDER_GIT_COMMIT) so drift
// between the running build and main is detectable — a stale build silently
// served an outdated API for ~2 months because nothing surfaced the version.
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    uptime: process.uptime(),
    commit: process.env.RENDER_GIT_COMMIT || process.env.GIT_COMMIT || 'unknown',
  });
});

// Full health check with database connectivity
app.get('/api/health/full', async (req, res) => {
  try {
    const totalResult = await pool.query('SELECT COUNT(*) FROM poems');
    const qf = servingFilters();
    const servedResult = qf
      ? await pool.query(`SELECT COUNT(*) FROM poems p WHERE 1=1 ${qf}`)
      : totalResult;
    res.json({
      status: 'ok',
      database: 'connected',
      totalPoems: parseInt(totalResult.rows[0].count),
      servedPoems: parseInt(servedResult.rows[0].count),
      uptime: process.uptime(),
    });
  } catch (error) {
    Sentry.captureException(error);
    res.status(500).json({
      status: 'error',
      database: 'disconnected',
      message: error.message,
    });
  }
});

// Get random poem
app.get(
  '/api/poems/random',
  [
    query('poet').optional().trim().isLength({ max: 100 }).withMessage('Poet name too long'),
    query('exclude').optional().trim().isLength({ max: 2000 }).withMessage('Exclude list too long'),
    query('curated')
      .optional()
      .trim()
      .isIn(['0', '1', 'true', 'false'])
      .withMessage('Invalid curated flag'),
    validate,
  ],
  async (req, res) => {
    try {
      const { poet, exclude, curated } = req.query;

      // Curated mode: bias the random serve by taste profile (favor/avoid tiers
      // across mood/topic/motif). Gated on the categorization layer being present;
      // degrades to plain random otherwise. Downvote exclusion rides on `exclude`
      // (the client already knows the user's downvotes and appends them).
      const curatedOn = hasCategorization && (curated === '1' || curated === 'true');
      const curation = curatedOn
        ? curationSql(resolveProfile(null))
        : { joinSql: '', orderExpr: 'RANDOM()' };

      // Parse and validate exclude param (comma-separated integer IDs, max 200)
      let excludeIds = [];
      if (exclude) {
        excludeIds = exclude
          .split(',')
          .map((s) => parseInt(s.trim(), 10))
          .filter((n) => Number.isInteger(n) && n > 0)
          .slice(0, 200);
      }

      let query = `
      SELECT
        p.id,
        p.title,
        ${poemContentExpr()} as arabic,
        po.name as poet,
        t.name as theme
        ${poetNameEnExpr()}
        ${titleEnExpr()}
        ${translationSelectExpr()}
        ${categorizationSelectExpr()}
      FROM poems p
      JOIN poets po ON p.poet_id = po.id
      JOIN themes t ON p.theme_id = t.id
      ${curation.joinSql}
    `;

      const params = [];
      let paramIndex = 1;
      // Tracked explicitly rather than sniffed with `query.includes('WHERE')`.
      // The SELECT list now carries a correlated subquery whose own WHERE would
      // make that test true with no top-level WHERE present, appending a bare
      // `AND ...` after the JOINs.
      let hasWhere = false;

      if (poet && poet !== 'All') {
        query += ` WHERE po.name = $${paramIndex} ${servingFilters()}`;
        params.push(poet);
        paramIndex++;
        hasWhere = true;
      } else {
        const qf = servingFilters();
        if (qf) {
          query += ` WHERE 1=1 ${qf}`;
          hasWhere = true;
        }
      }

      // Add exclude clause using parameterized ANY() to prevent SQL injection
      if (excludeIds.length > 0) {
        query += hasWhere
          ? ` AND p.id != ALL($${paramIndex})`
          : ` WHERE p.id != ALL($${paramIndex})`;
        params.push(excludeIds);
        paramIndex++;
      }

      query += ` ORDER BY ${curation.orderExpr} LIMIT 1`;

      let result = await pool.query(query, params);

      // Fallback: if no unseen poems remain, return any random poem (ignore exclude)
      if (result.rows.length === 0 && excludeIds.length > 0) {
        log.info(
          'Poems',
          `All ${excludeIds.length} excluded poems exhausted, falling back to unrestricted random`
        );
        // Re-run without the exclude clause
        let fallbackQuery = `
        SELECT
          p.id,
          p.title,
          ${poemContentExpr()} as arabic,
          po.name as poet,
          t.name as theme
          ${poetNameEnExpr()}
          ${translationSelectExpr()}
          ${categorizationSelectExpr()}
        FROM poems p
        JOIN poets po ON p.poet_id = po.id
        JOIN themes t ON p.theme_id = t.id
        ${curation.joinSql}
      `;
        const fallbackParams = [];
        if (poet && poet !== 'All') {
          fallbackQuery += ` WHERE po.name = $1 ${servingFilters()}`;
          fallbackParams.push(poet);
        } else {
          const qf = servingFilters();
          if (qf) fallbackQuery += ` WHERE 1=1 ${qf}`;
        }
        fallbackQuery += ` ORDER BY ${curation.orderExpr} LIMIT 1`;
        result = await pool.query(fallbackQuery, fallbackParams);
      }

      if (result.rows.length === 0) {
        return res.status(404).json({ error: 'No poems found' });
      }

      const poem = result.rows[0];

      log.debug('DB', 'Raw poem keys', Object.keys(poem));
      log.debug('DB', `Arabic field: exists=${'arabic' in poem}, type=${typeof poem.arabic}`);

      // Format the response to match the frontend structure
      const formattedPoem = attachCategorization(formatPoem(poem), poem);

      // Include cached translations when available
      if (poem.cached_translation) formattedPoem.cachedTranslation = poem.cached_translation;
      if (poem.cached_explanation) formattedPoem.cachedExplanation = poem.cached_explanation;
      if (poem.cached_author_bio) formattedPoem.cachedAuthorBio = poem.cached_author_bio;

      log.info(
        'Poems',
        `Random poem: id=${poem.id}, poet=${poem.poet}, arabic_len=${formattedPoem.arabic?.length || 0}${poem.cached_translation ? ', has_translation' : ''}`
      );
      res.json(formattedPoem);
    } catch (error) {
      Sentry.captureException(error);
      log.error('Poems', `Error fetching random poem: ${error.message}`, error.stack);
      res.status(500).json({ error: 'Internal server error' });
    }
  }
);

// Get poems by poet
app.get(
  '/api/poems/by-poet/:poet',
  [
    param('poet')
      .trim()
      .isLength({ min: 1, max: 100 })
      .withMessage('Poet name must be 1-100 characters'),
    query('limit').optional().isInt({ min: 1, max: 100 }).withMessage('Limit must be 1-100'),
    query('offset').optional().isInt({ min: 0 }).withMessage('Offset must be >= 0'),
    validate,
  ],
  async (req, res) => {
    try {
      const { poet } = req.params;
      const { limit = 10, offset = 0 } = req.query;

      // Convert query params to integers for type safety
      const limitNum = parseInt(limit, 10);
      const offsetNum = parseInt(offset, 10);

      const query = `
      SELECT
        p.id,
        p.title,
        ${poemContentExpr()} as arabic,
        po.name as poet,
        t.name as theme
        ${poetNameEnExpr()}
        ${titleEnExpr()}
        ${categorizationSelectExpr()}
      FROM poems p
      JOIN poets po ON p.poet_id = po.id
      JOIN themes t ON p.theme_id = t.id
      WHERE po.name = $1 ${servingFilters()}
      ORDER BY RANDOM()
      LIMIT $2 OFFSET $3
    `;

      const result = await pool.query(query, [poet, limitNum, offsetNum]);

      const poems = result.rows.map((row) => attachCategorization(formatPoem(row), row));

      log.info('Poems', `By poet "${poet}": returned ${poems.length} poems`);
      res.json(poems);
    } catch (error) {
      Sentry.captureException(error);
      log.error('Poems', `Error fetching poems by poet: ${error.message}`, error.stack);
      res.status(500).json({ error: 'Internal server error' });
    }
  }
);

// Get list of available poets
app.get('/api/poets', async (req, res) => {
  try {
    const qf = servingFilters();
    const all = String(req.query.all || '') === '1' || String(req.query.all || '') === 'true';
    let limit = parseInt(req.query.limit, 10);
    if (!Number.isInteger(limit) || limit < 1) limit = all ? 2000 : 50;
    limit = Math.min(limit, 2000);
    const query = `
      SELECT DISTINCT po.name${hasPoetNameEn ? ', po.name_en' : ''}, COUNT(p.id) as poem_count
      FROM poets po
      JOIN poems p ON po.id = p.poet_id
      ${qf ? 'WHERE 1=1 ' + qf : ''}
      GROUP BY po.name${hasPoetNameEn ? ', po.name_en' : ''}
      HAVING COUNT(p.id) > 0
      ORDER BY poem_count DESC
      LIMIT ${limit}
    `;

    const result = await pool.query(query);
    log.info('Poets', `Returned ${result.rows.length} poets`);
    res.json(result.rows);
  } catch (error) {
    Sentry.captureException(error);
    log.error('Poets', `Error fetching poets: ${error.message}`, error.stack);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Search poems
app.get(
  '/api/poems/search',
  [
    query('q')
      .trim()
      .notEmpty()
      .withMessage('Search query required')
      .isLength({ max: 200 })
      .withMessage('Search query too long'),
    query('limit').optional().isInt({ min: 1, max: 100 }).withMessage('Limit must be 1-100'),
    validate,
  ],
  async (req, res) => {
    try {
      const { q, limit = 10 } = req.query;

      // Convert query param to integer for type safety
      const limitNum = parseInt(limit, 10);

      const query = `
      SELECT
        p.id,
        p.title,
        ${poemContentExpr()} as arabic,
        po.name as poet,
        t.name as theme
        ${poetNameEnExpr()}
        ${titleEnExpr()}
        ${categorizationSelectExpr()}
      FROM poems p
      JOIN poets po ON p.poet_id = po.id
      JOIN themes t ON p.theme_id = t.id
      WHERE (p.title ILIKE $1 OR p.content ILIKE $1 OR po.name ILIKE $1) ${servingFilters()}
      LIMIT $2
    `;

      const result = await pool.query(query, [`%${q}%`, limitNum]);

      const poems = result.rows.map((row) => attachCategorization(formatPoem(row), row));

      log.info('Search', `Query "${q}": returned ${poems.length} results`);
      res.json(poems);
    } catch (error) {
      Sentry.captureException(error);
      log.error('Search', `Error searching poems: ${error.message}`, error.stack);
      res.status(500).json({ error: 'Internal server error' });
    }
  }
);

/**
 * Build the UNSCOPED half of /api/categories: dimensions, families, and the two
 * distribution histograms. Four aggregate queries over the whole servable
 * corpus, ~850ms, and identical for every caller — nothing in here reads
 * req.query. That is what makes it cacheable (see categoriesBase below).
 */
async function buildCategoriesBase() {
  // Every count on this endpoint is SERVING-SCOPED: joined through `poems` and
  // gated by servingFilters(), the same predicate the poem routes apply.
  //
  // It previously counted the whole 9,073-poem corpus while the feed can only
  // draw the ~4,767 that clear minQualityScore / maxVerseLines. Roughly half of
  // every number was unreachable, so "Abbasid, 3,207" promised a reader poems
  // that no query would ever return. Under scoring that gets worse rather than
  // better: a running total is a far more direct promise than a number on a
  // chip, so an inflated one is a more visible lie.
  //
  // The LEFT JOIN keeps values with zero servable poems in the payload (as a 0)
  // instead of dropping them from the picker, which is why the predicate sits
  // in the ON clause rather than a WHERE.
  const result = await pool.query(`
    WITH ${servableCte()}
    SELECT d.key AS dimension, d.label_ar AS dimension_ar, d.label_en AS dimension_en,
           d.cardinality, v.key AS value, v.label_ar, v.label_en,
           COUNT(s.id) AS poem_count
    FROM category_dimensions d
    JOIN category_values v ON v.dimension_id = d.id
    LEFT JOIN poem_categories pc ON pc.value_id = v.id
    LEFT JOIN servable s ON s.id = pc.poem_id
    GROUP BY d.id, d.key, d.label_ar, d.label_en, d.cardinality,
             v.id, v.key, v.label_ar, v.label_en, v.sort_order
    ORDER BY d.sort_order, v.sort_order
  `);
  // Group values under their dimension
  const byDim = new Map();
  for (const row of result.rows) {
    if (!byDim.has(row.dimension)) {
      byDim.set(row.dimension, {
        key: row.dimension,
        label_ar: row.dimension_ar,
        label_en: row.dimension_en,
        cardinality: row.cardinality,
        values: [],
      });
    }
    byDim.get(row.dimension).values.push({
      key: row.value,
      label_ar: row.label_ar,
      label_en: row.label_en,
      poem_count: parseInt(row.poem_count, 10),
    });
  }

  // Families group related values ACROSS dimensions. Each row carries the
  // family's cross-dimension poem_count (COUNT(DISTINCT poem_id) over any
  // member value) via a correlated subquery — same for every row of a family,
  // so we read it once when the family is first seen.
  const famResult = await pool.query(`
    WITH ${servableCte()}
    SELECT f.key AS family, f.label_ar AS family_ar, f.label_en AS family_en,
           f.sort_order AS family_sort,
           d.key AS dim, v.key AS value, v.label_ar, v.label_en,
           (SELECT COUNT(DISTINCT pc.poem_id)
              FROM poem_categories pc
              JOIN category_values v2 ON pc.value_id = v2.id
              JOIN servable s ON s.id = pc.poem_id
             WHERE v2.family_id = f.id) AS poem_count
    FROM category_families f
    JOIN category_values v ON v.family_id = f.id
    JOIN category_dimensions d ON v.dimension_id = d.id
    ORDER BY f.sort_order, d.sort_order, v.sort_order
  `);
  const byFamily = new Map();
  for (const row of famResult.rows) {
    if (!byFamily.has(row.family)) {
      byFamily.set(row.family, {
        key: row.family,
        label_ar: row.family_ar,
        label_en: row.family_en,
        sort_order: row.family_sort,
        poem_count: parseInt(row.poem_count, 10),
        values: [],
      });
    }
    byFamily.get(row.family).values.push({
      dim: row.dim,
      key: row.value,
      label_ar: row.label_ar,
      label_en: row.label_en,
    });
  }

  // Distributions power the two onboarding steps whose buckets are NOT part of
  // the taxonomy — era and difficulty. Both are continuous-ish columns
  // (poems.century, poems.accessibility_score) rather than category_values, so
  // there is no seeded list of options to read. Publishing the raw histograms
  // lets the client cut bands from the ACTUAL shape of the corpus instead of
  // hardcoding nominal ranges that don't match reality (accessibility is
  // nominally 0-10 but really tops out around 8.3, and century is dominated by
  // the 9th).
  //
  // Raw counts only — the banding itself lives in one shared pure function on
  // the client (src/services/categoryBands.js) so it is unit-testable and
  // behaves identically whether the histogram came from here or from a
  // client-side sample against an older server.
  const [eraDist, accDist] = await Promise.all([
    pool.query(`
      WITH ${servableCte()}
      SELECT po.era_id AS era_id, e.name AS era_name, p.century AS century,
             COUNT(*)::int AS poem_count
      FROM poems p
      JOIN servable s ON s.id = p.id
      JOIN poets po ON p.poet_id = po.id
      LEFT JOIN eras e ON po.era_id = e.id
      GROUP BY po.era_id, e.name, p.century
      ORDER BY p.century NULLS LAST, po.era_id
    `),
    pool.query(`
      WITH ${servableCte()}
      SELECT width_bucket(p.accessibility_score, 0, 10, 20) AS bucket,
             COUNT(*)::int AS poem_count
      FROM poems p
      JOIN servable s ON s.id = p.id
      WHERE p.accessibility_score IS NOT NULL
      GROUP BY bucket
      ORDER BY bucket
    `),
  ]);

  return {
    dimensions: Array.from(byDim.values()),
    families: Array.from(byFamily.values()),
    distributions: {
      // One row per (era, century) pair. century is null for the late/modern
      // eras — see the ERA_CENTURY note on by-category's century range params.
      eras: eraDist.rows.map((r) => ({
        era_id: r.era_id,
        era_name: r.era_name,
        century: r.century,
        poem_count: r.poem_count,
      })),
      // 20 half-unit buckets over the 0-10 accessibility scale. bucket N covers
      // [ (N-1)/2, N/2 ). Higher score = HARDER (1 = easy for Arabic learners,
      // 5 = requires deep classical knowledge) — the column name reads the
      // other way round, so don't invert it.
      accessibility: accDist.rows.map((r) => ({
        min: (r.bucket - 1) / 2,
        max: r.bucket / 2,
        poem_count: r.poem_count,
      })),
    },
  };
}

/* -------------------------------------------------------------------------- */
/* /api/categories cache                                                       */
/* -------------------------------------------------------------------------- */

/**
 * The unscoped taxonomy payload, cached in memory.
 *
 * WHY: this is the first thing a reader's browser asks for on /onboarding, and
 * it is ~850ms of aggregate work before a single chip can render. The answer
 * only changes when the offline categorization pipeline reruns — a manual job,
 * not something a request can trigger — so recomputing it per request buys
 * nothing.
 *
 * BOUNDING: exactly ONE entry, keyed by nothing. Scoped requests
 * (?family=…&mood=…) reuse this same base and compute only their `scope` block
 * on top, so the cascading-count key space — which is combinatorial and would
 * be an unbounded leak on a 512MB free instance — never becomes a cache key.
 * A scoped call still gets most of the win because the base was the expensive
 * half.
 *
 * INVALIDATION: age-based, stale-while-revalidate. Inside TTL we serve the
 * entry. Past TTL we serve the stale entry AND kick a background rebuild, so
 * nobody ever waits on the aggregates once the process is warm. The staleness
 * window is therefore TTL plus one rebuild (~1s): with the default 10 minutes,
 * a reader can see counts up to ~10 minutes behind a pipeline rerun. That is
 * fine — counts drift, chips don't. What would NOT be fine is serving a
 * taxonomy whose values no longer exist, and this cannot do that: the whole
 * payload is replaced atomically by one rebuild, never patched value-by-value,
 * so a reader sees an entirely-old or an entirely-new taxonomy and nothing in
 * between. A deploy or restart drops the cache outright.
 */
const CATEGORIES_TTL_MS = Number(process.env.CATEGORIES_CACHE_TTL_MS || 10 * 60 * 1000);
let categoriesBase = null; // { payload, builtAt }
let categoriesBaseInflight = null;

async function rebuildCategoriesBase() {
  // Single-flight: concurrent cold callers share one build instead of firing
  // four aggregate queries each.
  if (!categoriesBaseInflight) {
    categoriesBaseInflight = buildCategoriesBase()
      .then((payload) => {
        categoriesBase = { payload, builtAt: Date.now() };
        return categoriesBase;
      })
      .finally(() => {
        categoriesBaseInflight = null;
      });
  }
  return categoriesBaseInflight;
}

/**
 * Scoped `scope` blocks, in a SMALL BOUNDED LRU.
 *
 * Cascading counts mean /api/categories?family=…&mood=…&century… has
 * combinatorially many variants, so this is deliberately capped rather than
 * keyed-and-forgotten: at 64 entries of ~1KB it cannot grow past ~64KB no
 * matter what query strings arrive, which is the property that matters on a
 * free instance. Eviction is plain insertion-order LRU over a Map (re-insert on
 * hit moves the key to the end).
 *
 * The hit rate is lopsided in a useful way. The FIRST scoped step is
 * `?family=X` — about eight distinct keys shared by every reader, so it hits
 * almost always. Later steps are near-unique per reader and mostly miss, which
 * is exactly why we cap instead of trying to hold them all.
 *
 * Same freshness story as the base payload: entries carry a timestamp and are
 * dropped past CATEGORIES_TTL_MS. No stale-while-revalidate here — a miss costs
 * ~280ms and never blocks the picker, which keeps its unscoped numbers while
 * the count is in flight.
 */
const SCOPE_CACHE_MAX = 64;
const scopeCache = new Map(); // normalized query string -> { scope, builtAt }

function scopeCacheKey(query) {
  // Sorted so ?family=love&mood=x and ?mood=x&family=love are one entry.
  return JSON.stringify(
    Object.keys(query)
      .sort()
      .map((k) => [k, query[k]])
  );
}

function scopeCacheGet(key) {
  const hit = scopeCache.get(key);
  if (!hit) return undefined;
  if (Date.now() - hit.builtAt >= CATEGORIES_TTL_MS) {
    scopeCache.delete(key);
    return undefined;
  }
  scopeCache.delete(key);
  scopeCache.set(key, hit); // touch: most-recently-used moves to the end
  return hit.scope;
}

function scopeCacheSet(key, scope) {
  scopeCache.set(key, { scope, builtAt: Date.now() });
  while (scopeCache.size > SCOPE_CACHE_MAX) {
    scopeCache.delete(scopeCache.keys().next().value); // oldest first
  }
}

/**
 * Warm the taxonomy cache shortly after startup, so the first reader after a
 * cold start doesn't eat the aggregates on the first screen of /onboarding.
 * Render's free tier spins the instance down, which makes that the common case
 * rather than an edge one.
 *
 * DELAYED on purpose, and retried. Fired inline it races the seven startup
 * schema probes for connections on a pool still doing TLS handshakes to the
 * pooler, and loses: measured, the aggregates queued past the 5s
 * `query_timeout` and the warm-up died, leaving the first real request to pay
 * 2.8s — worse than no warm-up. Even 1.5s of headroom was not reliably enough,
 * so this backs off across a few attempts. Failing all of them is harmless: the
 * first request rebuilds the cache, which is just the old behaviour.
 */
const WARM_UP_DELAYS_MS = [4000, 15000, 45000];

function scheduleTaxonomyWarmUp(attempt = 0) {
  const delay = WARM_UP_DELAYS_MS[attempt];
  if (delay === undefined) return;
  const t = setTimeout(() => {
    rebuildCategoriesBase().catch((err) => {
      log.error('Categories', `Taxonomy warm-up attempt ${attempt + 1} failed: ${err.message}`);
      scheduleTaxonomyWarmUp(attempt + 1);
    });
  }, delay);
  // Never hold the process open for a cache warm-up (tests import server.js).
  t.unref?.();
}

async function getCategoriesBase() {
  if (categoriesBase) {
    if (Date.now() - categoriesBase.builtAt >= CATEGORIES_TTL_MS) {
      // Stale — refresh behind the reader's back. Errors must not reject here
      // or a transient DB blip becomes an unhandled rejection; we keep serving
      // the stale entry and try again on the next request.
      rebuildCategoriesBase().catch((err) =>
        log.error('Categories', `Background taxonomy refresh failed: ${err.message}`)
      );
    }
    return categoriesBase.payload;
  }
  return (await rebuildCategoriesBase()).payload;
}

// List the available categorization facets (dimensions + values, bilingual).
// Powers filter UIs. Returns [] gracefully when the migration hasn't run.
app.get('/api/categories', async (req, res) => {
  try {
    // Graceful pre-migration payload — every key present and empty, no DB touch,
    // so clients can render an empty state without null-checking each branch.
    // no-store, not the cached header below: this shape is a placeholder, and a
    // browser that cached it would keep showing an empty picker for max-age
    // after the migration finally ran.
    if (!hasCategorization) {
      res.set('Cache-Control', 'no-store');
      return res.json({
        dimensions: [],
        families: [],
        distributions: { eras: [], accessibility: [] },
      });
    }

    const base = await getCategoriesBase();

    // Counts SCOPED by the answers already given. Computed only when the caller
    // sent at least one filter param, so the unscoped payload — and every
    // existing caller of it — is byte-for-byte what it was.
    const key = scopeCacheKey(req.query);
    let scope = scopeCacheGet(key);
    if (scope === undefined) {
      scope = await scopedCategoryCounts(req.query);
      // scopedCategoryCounts returns null for a query with no filter params —
      // cache that too, so the unscoped path skips even the probe.
      scopeCacheSet(key, scope);
    }

    // Let the browser skip the round trip on a revisit. max-age is deliberately
    // shorter than the server TTL so a rerun of the pipeline reaches readers
    // roughly a minute after it reaches the server, and stale-while-revalidate
    // means even an expired copy paints instantly while the refresh runs.
    // Express already emits a weak ETag over the body, so a revalidation that
    // does reach us answers 304 off the cache with no DB work at all.
    res.set('Cache-Control', 'public, max-age=60, stale-while-revalidate=600');
    res.json({
      dimensions: base.dimensions,
      families: base.families,
      ...(scope ? { scope } : {}),
      distributions: base.distributions,
    });
  } catch (error) {
    Sentry.captureException(error);
    log.error('Categories', `Error listing categories: ${error.message}`, error.stack);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Filter/recommend poems by category facets.
// Query params (all optional, AND-combined):
//   <dimension>         — one query param per dimension key, READ FROM
//                         category_dimensions at startup (mood, topic, motif,
//                         and any future dimension e.g. form). Repeatable /
//                         comma-split value keys; a poem matches ANY value
//                         within a dimension and ALL specified dimensions.
//   family              — a category_families key; matches poems having ANY
//                         member value of that family (cross-dimension OR).
//   {dim}Mode           — 'and' | 'or' (default 'or'): combine the selected
//                         values of that dimension with AND (poem carries all)
//                         or OR (poem carries any). e.g. moodMode=and.
//   poet                — exact poet name or slug (mirrors /api/poems/by-poet).
//   era                 — poets.era_id (integer) OR an era name (poets.era_id
//                         resolved via eras.name).
//   century             — poems.century (integer CE, era-derived), exact match.
//   centuryFrom         — p.century >= N. Contiguous band lower bound.
//   centuryTo           — p.century <= N. Contiguous band upper bound.
//   includeUndated      — 1|true: NULL-century poems stay eligible alongside the
//                         centuryFrom/centuryTo range (they are ~25% of the
//                         corpus — late/modern eras with no representative
//                         century, NOT missing data).
//   undated             — 1|true: ONLY NULL-century poems. Expresses the
//                         late/modern band itself. Overrides the range params.
//   minIntensity        — emotional_intensity >= N (0-100)
//   maxIntensity        — emotional_intensity <= N (0-100)
//   minAccessibility    — accessibility_score >= N (0-10)
//   maxAccessibility    — accessibility_score <= N (0-10)
//   limit               — 1..50 (default 10). Randomized selection.
// Response: each poem includes moodPrimary, emotionalIntensity,
//   accessibilityLevel, a `confidence` summary (MAX per-label confidence across
//   the poem's assignments, 0-100), and the raw `categories` JSONB when present.
// IMPORTANT: registered BEFORE /api/poems/:id so it is not shadowed.
app.get('/api/poems/by-category', async (req, res) => {
  try {
    if (!hasCategorization) return res.json([]);

    const qf = servingFilters();
    const seed = qf ? [qf.replace(/^\s*AND\s+/i, '')] : []; // qf begins with "AND ..."
    // Filter parsing is shared with /api/categories' scoped counts so the two
    // endpoints can never drift — see buildCategoryFilters.
    const built = buildCategoryFilters(req.query);
    const params = built.params;
    const clauses = [...seed, ...built.clauses];

    // Explicit id set (e.g. a user's saved poems): return exactly those poems,
    // fully categorized and in the order given, bypassing the random pick + cap.
    const idsRaw = req.query.ids;
    let idList = null;
    if (idsRaw) {
      idList = String(idsRaw)
        .split(',')
        .map((s) => parseInt(s.trim(), 10))
        .filter(Number.isInteger)
        .slice(0, 200);
      if (!idList.length) idList = null;
    }
    let idsIdx = null;
    if (idList) {
      params.push(idList);
      idsIdx = params.length;
      clauses.push(`p.id = ANY($${idsIdx}::int[])`);
    }

    // Only the random path takes a LIMIT param; the id-set path returns all
    // matched ids (bounded to <=200 by the ANY filter). Pushing an unused param
    // makes pg reject the bind ("supplies N params, requires N-1").
    let limitIdx = null;
    if (!idList) {
      let limit = parseInt(req.query.limit, 10);
      limit = Number.isInteger(limit) ? Math.max(1, Math.min(50, limit)) : 10;
      params.push(limit);
      limitIdx = params.length;
    }

    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    // For an explicit id set, keep the caller's order and take all of them;
    // otherwise pick N random matching ids.
    const orderLimit = idList
      ? `ORDER BY array_position($${idsIdx}::int[], p.id::int)`
      : `ORDER BY RANDOM() LIMIT $${limitIdx}`;
    // Perf: pick matching poem ids on a minimal projection FIRST, then enrich
    // only those. Avoids running the content expr, per-row MAX(confidence)
    // subquery, and themes/translation joins across the whole filtered set (which
    // ORDER BY RANDOM() would otherwise materialize) — that was the read timeout.
    const result = await pool.query(
      `
      WITH matched AS (
        SELECT p.id
        FROM poems p
        JOIN poets po ON p.poet_id = po.id
        ${where}
        ${orderLimit}
      )
      SELECT
        p.id,
        p.title,
        ${poemContentExpr()} as arabic,
        po.name as poet,
        t.name as theme,
        p.mood_primary,
        p.emotional_intensity,
        p.accessibility_score,
        p.accessibility_factors,
        p.categories AS categories_json,
        po.era_id AS era_id,
        p.century AS century,
        (SELECT MAX(pc.confidence) FROM poem_categories pc WHERE pc.poem_id = p.id) AS confidence
        ${poetNameEnExpr()}
        ${titleEnExpr()}
        ${translationSelectExpr()}
      FROM poems p
      JOIN poets po ON p.poet_id = po.id
      JOIN themes t ON p.theme_id = t.id
      WHERE p.id IN (SELECT id FROM matched)
      ${idList ? `ORDER BY array_position($${idsIdx}::int[], p.id::int)` : ''}
    `,
      params
    );

    const poems = result.rows.map((poem) => {
      // Confidence summary: MAX per-label confidence across this poem's
      // category assignments (0-100), plus the raw categories JSONB (which
      // holds the per-value `confidences` object) when present.
      const formatted = attachCategorization(formatPoem(poem), poem);
      if (poem.cached_translation) formatted.cachedTranslation = poem.cached_translation;
      return formatted;
    });

    log.info('Categories', `by-category returned ${poems.length} poems`);
    res.json(poems);
  } catch (error) {
    Sentry.captureException(error);
    log.error('Categories', `Error filtering by category: ${error.message}`, error.stack);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Get poem by ID (for deep links / sharing)
// IMPORTANT: This route uses :id param and must be registered AFTER all /api/poems/<literal> routes
// (random, by-poet, search) to avoid shadowing them.
app.get(
  '/api/poems/:id',
  [param('id').isInt({ min: 1 }).withMessage('Poem ID must be a positive integer'), validate],
  async (req, res) => {
    try {
      const { id } = req.params;

      const result = await pool.query(
        `
      SELECT
        p.id,
        p.title,
        ${poemContentExpr()} as arabic,
        po.name as poet,
        t.name as theme
        ${poetNameEnExpr()}
        ${titleEnExpr()}
        ${translationSelectExpr()}
        ${categorizationSelectExpr()}
      FROM poems p
      JOIN poets po ON p.poet_id = po.id
      JOIN themes t ON p.theme_id = t.id
      WHERE p.id = $1
    `,
        [id]
      );

      if (result.rows.length === 0) {
        return res.status(404).json({ error: 'Poem not found' });
      }

      const poem = result.rows[0];

      const formattedPoem = attachCategorization(formatPoem(poem), poem);

      if (poem.cached_translation) formattedPoem.cachedTranslation = poem.cached_translation;
      if (poem.cached_explanation) formattedPoem.cachedExplanation = poem.cached_explanation;
      if (poem.cached_author_bio) formattedPoem.cachedAuthorBio = poem.cached_author_bio;

      log.info(
        'Poems',
        `By ID: ${id}, poet=${poem.poet}${poem.cached_translation ? ', has_translation' : ''}`
      );
      res.json(formattedPoem);
    } catch (error) {
      Sentry.captureException(error);
      log.error('Poems', `Error fetching poem by ID: ${error.message}`, error.stack);
      res.status(500).json({ error: 'Internal server error' });
    }
  }
);

// Save cached translation for a poem (write-once, rate-limited)
const translationWriteLimit = rateLimit({
  windowMs: 60_000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
});

app.post(
  '/api/poems/:id/translation',
  translationWriteLimit,
  [param('id').isInt({ min: 1 }).withMessage('Invalid poem ID'), validate],
  async (req, res) => {
    if (!hasTranslationColumns) {
      return res.status(503).json({ error: 'Translation columns not available' });
    }

    try {
      const { translation, explanation, authorBio } = req.body;

      // Content validation
      if (!translation || typeof translation !== 'string') {
        return res.status(400).json({ error: 'translation is required and must be a string' });
      }
      if (
        translation.length > 10_000 ||
        (explanation?.length || 0) > 10_000 ||
        (authorBio?.length || 0) > 5_000
      ) {
        return res.status(400).json({ error: 'Content exceeds maximum length' });
      }

      // Drop the ANGLE BRACKETS, not tag-shaped runs. The previous
      // `/<[^>]*>/g` required a closing `>`, so an unterminated tag passed
      // through whole:
      //   "<img src=x onerror=alert(1)"  ->  unchanged
      // This body is client-supplied, so that mattered more here than on the
      // rationale route. Removing the characters has no bypass: once every `<`
      // is gone nothing downstream can reassemble one.
      //
      // Stripping rather than escaping because the app renders these as React
      // text children (no dangerouslySetInnerHTML reaches them), so `&lt;`
      // would be shown to the reader literally.
      //
      // '*' goes too: it is the corpus verse separator, and services/database.js
      // turns every '*' into a newline on read. A model that writes a title in
      // markdown italics — "*Saqt al-Zand*" — therefore splits one verse into
      // three and shifts the rest of the poem out of alignment with the Arabic.
      // In the explanation and bio it is only markdown that renders literally,
      // so dropping it there is a tidy-up rather than a fix.
      const clean = (s) => s?.replace(/[<>*]/g, '') || null;

      // Only write if not already translated (write-once guard)
      const result = await pool.query(
        `UPDATE poems SET cached_translation = $1, cached_explanation = $2,
       cached_author_bio = $3, translated_at = NOW()
       WHERE id = $4 AND translated_at IS NULL
       RETURNING id`,
        [clean(translation), clean(explanation), clean(authorBio), req.params.id]
      );

      if (result.rowCount === 0) {
        return res.json({ status: 'already_translated' });
      }

      log.info('Translation', `Saved translation for poem ${req.params.id}`);
      res.json({ status: 'saved' });
    } catch (error) {
      Sentry.captureException(error);
      log.error('Translation', `Error saving translation: ${error.message}`, error.stack);
      res.status(500).json({ error: 'Internal server error' });
    }
  }
);

// ── Classifier rationale, in English ──────────────────────────────────────
//
// `categories.rationale` is the classifier's own one-line justification, and it
// is Arabic-only for every row tagged before prompt version distill-2. distill-2
// asks the model for `categories.rationale_en` in the same call, so new rows
// arrive bilingual; this route is how the ~9k rows already in the table catch
// up. BOTH paths write the SAME field, so a poem can never carry two English
// rationales that disagree, and this route goes quiet on its own as the corpus
// is reclassified.
//
// Shape note: /api/poems/:id/translation has the client translate and then POST
// the text back. This one translates server-side in a single hop instead. The
// reason is not symmetry but ownership — the input is a sentence WE generated
// and store, the key is already here, and a two-hop shape would mean accepting
// arbitrary client prose as the canonical English for a field the whole corpus
// reads. The property that mattered about the translation route is kept: the
// result lands in Postgres, so exactly one reader ever pays for it.
const rationaleTranslateLimit = rateLimit({
  windowMs: 60_000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
});

// Kept deliberately tight. This is one sentence; a long output means the model
// started explaining the poem rather than translating our sentence about it.
const RATIONALE_EN_MAX = 600;

app.post(
  '/api/poems/:id/rationale-translation',
  rationaleTranslateLimit,
  [param('id').isInt({ min: 1 }).withMessage('Invalid poem ID'), validate],
  async (req, res) => {
    if (!hasCategorization) {
      return res.status(503).json({ error: 'Categorization layer not available' });
    }

    try {
      const { rows } = await pool.query(
        `SELECT categories->>'rationale' AS rationale,
                categories->>'rationale_en' AS rationale_en
           FROM poems WHERE id = $1`,
        [req.params.id]
      );

      if (rows.length === 0) return res.status(404).json({ error: 'Poem not found' });

      const { rationale, rationale_en: existing } = rows[0];

      // The second reader's request stops here — no model call, no write.
      if (existing) return res.json({ rationaleEn: existing, status: 'cached' });

      // Nothing to translate. Not an error: most of the corpus predates the
      // rationale field entirely.
      if (!rationale) return res.json({ rationaleEn: null, status: 'no_rationale' });

      // Read at request time rather than off the module-level GEMINI_API_KEY
      // const, so both branches are reachable in a test without reloading the
      // module. Same value in production, where the env is fixed at boot.
      const apiKey = process.env.GEMINI_API_KEY || '';

      // No key is a normal deployment, not a fault. The client keeps showing
      // the Arabic, which is the source of truth anyway.
      if (!apiKey) {
        return res.status(503).json({ error: 'AI features unavailable: no API key configured' });
      }

      const response = await fetch(
        `${GEMINI_BASE}/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  {
                    text:
                      'Translate this Arabic sentence into English. It is a literary ' +
                      'classifier’s one-line justification for the categories it assigned ' +
                      'to a poem. Return ONLY the English sentence — no quotes, no ' +
                      'preamble, no notes. Do not add meaning that is not in the Arabic.\n\n' +
                      rationale,
                  },
                ],
              },
            ],
            generationConfig: {
              temperature: 0.2,
              maxOutputTokens: 400,
              // 2.5 spends maxOutputTokens on thinking BEFORE it emits a token
              // of the answer. Without this the sentence comes back chopped
              // mid-clause, and this route persists its output — so a truncated
              // reply would be the English rationale for that poem forever.
              thinkingConfig: { thinkingBudget: 0 },
            },
          }),
        }
      );

      if (!response.ok) {
        log.error('Rationale', `Upstream translate failed: ${response.status}`);
        return res.status(502).json({ error: 'Translation failed' });
      }

      const data = await response.json();
      const candidate = data?.candidates?.[0];

      // Belt and braces alongside thinkingBudget: anything that did not finish
      // cleanly is discarded rather than written. Persisting half a sentence is
      // worse than showing none, because nothing would ever replace it.
      if (candidate?.finishReason && candidate.finishReason !== 'STOP') {
        log.error('Rationale', `Discarding ${candidate.finishReason} reply`);
        return res.status(502).json({ error: 'Translation failed' });
      }

      const text = (candidate?.content?.parts || [])
        .map((p) => p?.text || '')
        .join('')
        .trim()
        // One sentence, one line. The model wraps at its own width and the
        // panel renders this in a <p>, so a stray newline would survive into
        // every copy-paste of a field we only ever write once.
        .replace(/\s+/g, ' ')
        // Models like to wrap a bare sentence in quotes despite being told not to.
        .replace(/^["'“”]+|["'“”]+$/g, '')
        // Drop the ANGLE BRACKETS, not tag-shaped runs. `/<[^>]*>/g` needs a
        // closing `>`, so an unterminated tag passes through whole:
        //   "<img src=x onerror=alert(1)"  ->  unchanged
        // Removing the characters themselves has no bypass — once every `<` is
        // gone, nothing downstream can reassemble one. This is a sentence we
        // generated from our own prompt and it has no business containing
        // markup, so there is nothing legitimate to preserve here.
        .replace(/[<>]/g, '')
        .slice(0, RATIONALE_EN_MAX)
        .trim();

      if (!text) return res.status(502).json({ error: 'Translation failed' });

      // Merged into the existing JSONB rather than replacing it, and guarded so
      // a race between two first readers cannot overwrite a value that landed
      // first (including one the classifier itself wrote under distill-2).
      await pool.query(
        `UPDATE poems
            SET categories = jsonb_set(COALESCE(categories, '{}'::jsonb), '{rationale_en}', to_jsonb($1::text), true)
          WHERE id = $2 AND (categories->>'rationale_en') IS NULL`,
        [text, req.params.id]
      );

      log.info('Rationale', `Translated rationale for poem ${req.params.id}`);
      res.json({ rationaleEn: text, status: 'translated' });
    } catch (error) {
      Sentry.captureException(error);
      log.error('Rationale', `Error translating rationale: ${error.message}`, error.stack);
      res.status(500).json({ error: 'Internal server error' });
    }
  }
);

// ═══════════════════════════════════════════════════════════════
// POEM EVENTS (downvote + analytics)
// ═══════════════════════════════════════════════════════════════

const poemEventLimit = rateLimit({
  windowMs: 60_000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
});

// POST /api/poems/:id/downvote — record a downvote
app.post(
  '/api/poems/:id/downvote',
  poemEventLimit,
  [
    param('id').isInt({ min: 1 }).withMessage('Poem ID must be a positive integer'),
    body('userId').isString().notEmpty().withMessage('userId is required'),
    validate,
  ],
  async (req, res) => {
    if (!hasPoemEventsTable) {
      return res.status(503).json({ error: 'Poem events table not available' });
    }
    try {
      const { userId } = req.body;
      await pool.query(
        `INSERT INTO poem_events (user_id, poem_id, event_type, metadata)
       VALUES ($1, $2, 'downvote', '{"reason":"low_quality"}')
       ON CONFLICT DO NOTHING`,
        [userId, req.params.id]
      );
      log.info('PoemEvents', `Downvote recorded: poem=${req.params.id}, user=${userId}`);
      res.json({ status: 'downvoted' });
    } catch (error) {
      Sentry.captureException(error);
      log.error('PoemEvents', `Error recording downvote: ${error.message}`, error.stack);
      res.status(500).json({ error: 'Internal server error' });
    }
  }
);

// DELETE /api/poems/:id/downvote — remove a downvote
app.delete(
  '/api/poems/:id/downvote',
  poemEventLimit,
  [
    param('id').isInt({ min: 1 }).withMessage('Poem ID must be a positive integer'),
    body('userId').isString().notEmpty().withMessage('userId is required'),
    validate,
  ],
  async (req, res) => {
    if (!hasPoemEventsTable) {
      return res.status(503).json({ error: 'Poem events table not available' });
    }
    try {
      const { userId } = req.body;
      await pool.query(
        `DELETE FROM poem_events WHERE user_id = $1 AND poem_id = $2 AND event_type = 'downvote'`,
        [userId, req.params.id]
      );
      log.info('PoemEvents', `Downvote removed: poem=${req.params.id}, user=${userId}`);
      res.json({ status: 'removed' });
    } catch (error) {
      Sentry.captureException(error);
      log.error('PoemEvents', `Error removing downvote: ${error.message}`, error.stack);
      res.status(500).json({ error: 'Internal server error' });
    }
  }
);

// POST /api/poems/:id/event — record a generic poem event
const VALID_EVENT_TYPES = ['downvote', 'save', 'serve', 'share', 'copy', 'view'];
const TOGGLE_EVENT_TYPES = ['downvote', 'save'];

app.post(
  '/api/poems/:id/event',
  poemEventLimit,
  [
    param('id').isInt({ min: 1 }).withMessage('Poem ID must be a positive integer'),
    body('userId').isString().notEmpty().withMessage('userId is required'),
    body('eventType')
      .isString()
      .isIn(VALID_EVENT_TYPES)
      .withMessage(`eventType must be one of: ${VALID_EVENT_TYPES.join(', ')}`),
    validate,
  ],
  async (req, res) => {
    if (!hasPoemEventsTable) {
      return res.status(503).json({ error: 'Poem events table not available' });
    }
    try {
      const { userId, eventType, metadata } = req.body;
      const metadataJson =
        metadata && typeof metadata === 'object' ? JSON.stringify(metadata) : '{}';

      if (TOGGLE_EVENT_TYPES.includes(eventType)) {
        await pool.query(
          `INSERT INTO poem_events (user_id, poem_id, event_type, metadata)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT DO NOTHING`,
          [userId, req.params.id, eventType, metadataJson]
        );
      } else {
        await pool.query(
          `INSERT INTO poem_events (user_id, poem_id, event_type, metadata)
         VALUES ($1, $2, $3, $4)`,
          [userId, req.params.id, eventType, metadataJson]
        );
      }

      log.info(
        'PoemEvents',
        `Event recorded: type=${eventType}, poem=${req.params.id}, user=${userId}`
      );
      res.json({ status: 'recorded' });
    } catch (error) {
      Sentry.captureException(error);
      log.error('PoemEvents', `Error recording event: ${error.message}`, error.stack);
      res.status(500).json({ error: 'Internal server error' });
    }
  }
);

// ═══════════════════════════════════════════════════════════════
// GEMINI API PROXY (keeps API key server-side)
// ═══════════════════════════════════════════════════════════════

const GEMINI_API_KEY = process.env.GEMINI_API_KEY || '';
const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta';

// GET /api/ai/models — list available models
app.get('/api/ai/models', async (req, res) => {
  try {
    if (!GEMINI_API_KEY) {
      return res.status(503).json({ error: 'AI features unavailable: no API key configured' });
    }
    const response = await fetch(`${GEMINI_BASE}/models?key=${GEMINI_API_KEY}`);
    const data = await response.json();
    if (!response.ok) {
      return res.status(response.status).json(data);
    }
    res.json(data);
  } catch (error) {
    Sentry.captureException(error);
    log.error('AI Proxy', `Model listing failed: ${error.message}`);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/ai/:model/:action — proxy generateContent / streamGenerateContent
app.post('/api/ai/:model/:action', async (req, res) => {
  try {
    const { model, action } = req.params;

    // Validate model name to prevent SSRF (before any upstream requests)
    if (!/^gemini-[\w.-]+$/.test(model)) {
      return res.status(400).json({ error: 'Invalid model name' });
    }

    // Only allow known actions
    const allowedActions = ['generateContent', 'streamGenerateContent'];
    if (!allowedActions.includes(action)) {
      return res.status(400).json({ error: 'Invalid action' });
    }

    if (!GEMINI_API_KEY) {
      return res.status(503).json({ error: 'AI features unavailable: no API key configured' });
    }

    const sseParam = action === 'streamGenerateContent' ? '&alt=sse' : '';
    const url = `${GEMINI_BASE}/models/${model}:${action}?key=${GEMINI_API_KEY}${sseParam}`;

    if (action === 'streamGenerateContent') {
      const controller = new AbortController();
      req.on('close', () => controller.abort());

      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(req.body),
        signal: controller.signal,
      });

      if (!response.ok) {
        const errorData = await response.text();
        return res.status(response.status).send(errorData);
      }

      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');

      const reader = response.body.getReader();
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done || res.writableEnded) break;
          res.write(value);
        }
      } catch (err) {
        if (err.name !== 'AbortError') throw err;
      } finally {
        if (!res.writableEnded) res.end();
      }
    } else {
      // Non-streaming: forward as normal JSON
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(req.body),
      });
      const data = await response.json();
      if (!response.ok) {
        return res.status(response.status).json(data);
      }
      res.json(data);
    }
  } catch (error) {
    Sentry.captureException(error);
    log.error('AI Proxy', `Proxy failed: ${error.message}`);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ═══════════════════════════════════════════════════════════════
// GEMINI LIVE API — WebSocket TTS (fallback for rate-limited REST TTS)
// ═══════════════════════════════════════════════════════════════
app.post('/api/ai/live-tts', async (req, res) => {
  const LIVE_MODEL = 'models/gemini-3.8-live';
  const WS_FIRST_CHUNK_TIMEOUT = 20000; // fail fast if the model never starts responding
  const WS_IDLE_TIMEOUT = 25000; // after audio starts, no chunk for this long = stalled
  // Per-request wall-clock ceiling. Streaming keeps the HTTP connection alive with
  // flowing data, so it can run long (a multi-minute recitation). The buffering path
  // holds one silent request open, so it gets a tighter cap to stay under proxy limits.
  // gemini-3.8-live: generationComplete = last audio is out. Output transcription (word
  // timings, refusal guard) can trail it by a moment, so wait this long for it, then close.
  // turnComplete (about 10s later) still ends the stream sooner if it arrives first.
  const WS_GENERATION_GRACE = 1500;
  const WS_MAX_STREAM = 180000;
  const WS_MAX_BUFFER = 90000;

  const { text, voiceName, systemInstruction, temperature } = req.body || {};
  if (!text || typeof text !== 'string' || !text.trim()) {
    return res.status(400).json({ error: 'Missing or empty "text" field' });
  }
  // TTS_FAKE=1 (CI, local runs with no key): a quiet tone shaped like the real stream, two seconds a line.
  if (process.env.TTS_FAKE === '1') {
    const rate = 24000;
    const seconds = Math.max(2, text.split('\n').filter((l) => l.trim()).length * 2);
    const pcm = Buffer.alloc(Math.round(seconds * rate) * 2);
    for (let i = 0; i < pcm.length / 2; i++)
      pcm.writeInt16LE(Math.round(Math.sin((i / rate) * 2 * Math.PI * 220) * 600), i * 2);
    const parts = [];
    for (let at = 0; at < pcm.length; at += rate)
      parts.push(pcm.subarray(at, at + rate).toString('base64'));
    if (req.query.stream !== '1' && req.query.stream !== 'sse')
      return res.json({ audioData: pcm.toString('base64') });
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    if (typeof res.flushHeaders === 'function') res.flushHeaders();
    const send = (o) => res.write(`data: ${JSON.stringify(o)}\n\n`);
    let n = 0;
    // The fake Iapetus refuses, the way Gemini Live sometimes does: audio arrives, and the words say so.
    const refuses = voiceName === 'Iapetus';
    send({ meta: { sampleRate: rate, mimeType: 'audio/pcm;rate=24000' } });
    const timer = setInterval(() => {
      if (refuses && n === 1) {
        n++;
        return send({ transcript: "I'm just a language model and can't help with that." });
      }
      if (n < parts.length) return send({ chunk: parts[n++] });
      clearInterval(timer);
      send({ done: true, chunks: n, reason: 'complete' });
      res.end();
    }, 40);
    res.on('close', () => clearInterval(timer));
    return;
  }
  if (!GEMINI_API_KEY) {
    return res.status(503).json({ error: 'AI features unavailable: no API key configured' });
  }

  const voice = voiceName || 'Fenrir';
  const temp = temperature != null ? parseFloat(temperature) : 0;
  const streaming = req.query.stream === '1' || req.query.stream === 'sse';

  log.info(
    'Live TTS',
    `Request | model: ${LIVE_MODEL} | voice: ${voice} | temp: ${temp} | text: ${text.length} chars | mode: ${streaming ? 'stream' : 'buffer'}`
  );

  const wsUrl = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${GEMINI_API_KEY}`;
  const t0 = Date.now();
  const ms = () => `+${Date.now() - t0}ms`;

  /**
   * Open one Live API WebSocket session and drive callbacks as audio arrives.
   * Shared by the streaming (SSE) and buffering (JSON) paths so the protocol
   * handling lives in one place.
   *
   * Contract: `onFail` only fires BEFORE any audio chunk (so a caller can safely
   * fall back to REST). Once the first chunk has arrived, every terminal event
   * (generationComplete, turnComplete, interrupt, ws-close, idle, max) resolves through `onDone` with
   * whatever audio was received — partial audio is still usable.
   *
   * @returns {() => void} canceller that closes the socket (for client disconnects)
   */
  const runSession = ({ maxMs, onFirstChunk, onChunk, onDone, onFail, onTranscript }) => {
    let settled = false;
    let chunkCount = 0;
    let firstChunkTimer = null;
    let idleTimer = null;
    let graceTimer = null;
    let totalBytes = 0;
    let bytesAtLastTranscriptEnd = 0; // byte offset where the current fragment's audio started
    const transcriptFragments = [];

    const clearTimers = () => {
      clearTimeout(firstChunkTimer);
      clearTimeout(idleTimer);
      clearTimeout(graceTimer);
      clearTimeout(maxTimer);
    };
    const done = (reason) => {
      if (settled) return;
      settled = true;
      clearTimers();
      try {
        ws.close();
      } catch {}
      onDone(reason, chunkCount, { transcriptFragments, totalBytes });
    };
    const fail = (err) => {
      if (settled) return;
      settled = true;
      clearTimers();
      try {
        ws.close();
      } catch {}
      onFail(err, chunkCount);
    };
    // Past the first chunk, "stop" means "we're done with what we have", never a hard fail.
    const stop = (reason, err) => (chunkCount > 0 ? done(reason) : fail(err));

    const maxTimer = setTimeout(() => {
      log.error('Live TTS', `Max ${maxMs}ms reached (${ms()}) | ${chunkCount} chunks`);
      stop('max-duration', new Error(`Live TTS exceeded ${Math.round(maxMs / 1000)}s`));
    }, maxMs);
    const resetIdle = () => {
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        log.error(
          'Live TTS',
          `Idle ${WS_IDLE_TIMEOUT}ms, no new chunk (${ms()}) | ${chunkCount} chunks`
        );
        stop('idle', new Error('Live TTS stalled'));
      }, WS_IDLE_TIMEOUT);
    };

    const ws = new WebSocket(wsUrl);

    ws.on('open', () => {
      log.info('Live TTS', `WS connected (${ms()})`);
      const setupMsg = {
        setup: {
          model: LIVE_MODEL,
          generationConfig: {
            responseModalities: ['AUDIO'],
            speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } },
            ...(temp !== 0 ? { temperature: temp } : {}),
          },
          systemInstruction: {
            parts: [
              {
                text:
                  systemInstruction ||
                  'You are a text-to-speech reader. Read aloud the exact text provided by the user, word for word, with no additions, commentary, questions, or paraphrasing. Do not respond conversationally. Only speak the text as given.',
              },
            ],
          },
          outputAudioTranscription: {},
        },
      };
      ws.send(JSON.stringify(setupMsg));
    });

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString());

        // ── Setup complete — send the poem text ──────────────────────────
        if (msg.setupComplete !== undefined) {
          log.info('Live TTS', `Setup complete (${ms()}) | sending ${text.length}-char text`);
          firstChunkTimer = setTimeout(() => {
            log.error('Live TTS', `No audio within 20s — aborting (${ms()})`);
            fail(new Error('Live TTS: no audio data within 20s'));
          }, WS_FIRST_CHUNK_TIMEOUT);
          // clientContent + turnComplete:true is the correct format for native-audio
          // models: deliver a complete text turn and immediately start generating audio.
          ws.send(
            JSON.stringify({
              clientContent: { turns: [{ role: 'user', parts: [{ text }] }], turnComplete: true },
            })
          );
          return;
        }

        // ── API-level error ──────────────────────────────────────────────
        if (msg.error) {
          const errMsg = msg.error?.message || JSON.stringify(msg.error);
          log.error('Live TTS', `API error (${ms()}): ${errMsg}`);
          stop('api-error', new Error(`Gemini Live API error: ${errMsg}`));
          return;
        }

        // ── Audio / text parts ───────────────────────────────────────────
        if (msg.serverContent?.modelTurn?.parts) {
          const bytesBeforeMsg = totalBytes;
          let msgAudioBytes = 0;
          for (const part of msg.serverContent.modelTurn.parts) {
            if (part.inlineData?.data) {
              if (chunkCount === 0) {
                clearTimeout(firstChunkTimer);
                log.info(
                  'Live TTS',
                  `First audio chunk (${ms()}) | mime: ${part.inlineData.mimeType || 'audio/pcm'}`
                );
                if (onFirstChunk) onFirstChunk(part.inlineData.mimeType);
              }
              chunkCount++;
              const base64 = part.inlineData.data;
              const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
              const chunkBytes = Math.floor((base64.length * 3) / 4) - padding;
              totalBytes += chunkBytes;
              msgAudioBytes += chunkBytes;
              onChunk(base64);
              resetIdle();
            }
          }
          if (msgAudioBytes > 0) {
            log.info(
              'Live TTS',
              `[Frag] audio +${msgAudioBytes}B → total=${totalBytes} (${(totalBytes / 48000).toFixed(3)}s) | transcript-pending-from=${bytesBeforeMsg}`
            );
          }
        }

        // ── Output transcription (interleaved with audio) ──────────────────
        // The API sends transcription AFTER the audio it describes, so totalBytes
        // at this point is already past the end of this fragment's audio.
        // bytesAtLastTranscriptEnd holds the byte position where THIS fragment's
        // audio started (= where the previous fragment's audio ended).
        if (msg.serverContent?.outputTranscription?.text) {
          const fragText = msg.serverContent.outputTranscription.text;
          const stamp = bytesAtLastTranscriptEnd;
          transcriptFragments.push({
            text: fragText,
            audioBytesBefore: stamp,
          });
          bytesAtLastTranscriptEnd = totalBytes;
          log.info(
            'Live TTS',
            `[Frag] transcript "${fragText.slice(0, 50)}" | stamp=${stamp}B (${(stamp / 48000).toFixed(3)}s) → total=${totalBytes}B (${(totalBytes / 48000).toFixed(3)}s)`
          );
          // Forward timings the moment they exist — they lead the playhead by
          // seconds, so the client can light the exact word during streaming
          // instead of waiting for the end-of-turn 'done' event.
          if (onTranscript) onTranscript(transcriptFragments, totalBytes);
        }

        // ── Generation complete — the last audio is out ──────────────────
        // gemini-3.8-live sends generationComplete right after the final audio, then
        // turnComplete 9-15s later (real-time pacing). Audio in this same message was
        // handled above. Give trailing transcription a short grace, then end, instead
        // of idling until turnComplete.
        if (msg.serverContent?.generationComplete && !graceTimer) {
          log.info(
            'Live TTS',
            `Generation complete (${ms()}) | ${chunkCount} chunks total | closing in ${WS_GENERATION_GRACE}ms (or on turnComplete)`
          );
          clearTimeout(idleTimer);
          graceTimer = setTimeout(() => {
            log.info('Live TTS', `Ending: generationComplete (${ms()}) | ${chunkCount} chunks`);
            done('complete');
          }, WS_GENERATION_GRACE);
        }

        // ── Turn complete — fallback end (3.1 and any model without generationComplete) ──
        if (msg.serverContent?.turnComplete) {
          log.info(
            'Live TTS',
            `Turn complete (${ms()}) | ${chunkCount} chunks total | ending: turnComplete`
          );
          done('complete');
        }

        // ── Interrupted (model stopped mid-response) ─────────────────────
        if (msg.serverContent?.interrupted) {
          log.error('Live TTS', `Session interrupted by model (${ms()})`);
          stop('interrupted', new Error('Live TTS session interrupted before any audio'));
        }
      } catch (e) {
        log.error('Live TTS', `Message parse error: ${e.message}`);
      }
    });

    ws.on('error', (err) => {
      log.error('Live TTS', `WS error (${ms()}): ${err.message}`);
      stop('ws-error', err);
    });

    ws.on('close', (code, reason) => {
      const reasonStr = reason?.toString() || '';
      log.info(
        'Live TTS',
        `WS closed (${ms()}) | code: ${code}${reasonStr ? ` | ${reasonStr}` : ''}`
      );
      stop(
        'ws-close',
        new Error(`WebSocket closed: code=${code}${reasonStr ? ` (${reasonStr})` : ''}`)
      );
    });

    return () => {
      try {
        ws.close();
      } catch {}
    };
  };

  // ── Streaming path: forward each PCM chunk as an SSE event ─────────────────
  // First sound reaches the listener in ~1s instead of waiting for the whole
  // recitation to synthesize. Removes the old 60s buffer ceiling that 500'd long poems.
  if (streaming) {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no'); // disable proxy buffering (nginx/Render)
    if (typeof res.flushHeaders === 'function') res.flushHeaders();

    const sse = (obj) => {
      try {
        res.write(`data: ${JSON.stringify(obj)}\n\n`);
      } catch {}
    };

    const cancel = runSession({
      maxMs: WS_MAX_STREAM,
      onFirstChunk: (mime) =>
        sse({ meta: { sampleRate: 24000, mimeType: mime || 'audio/pcm;rate=24000' } }),
      onChunk: (b64) => sse({ chunk: b64 }),
      onTranscript: (frags, total) => {
        // The raw words, so the client can tell a refusal ("I'm just a language model...") from a recitation.
        sse({ transcript: frags[frags.length - 1]?.text ?? '' });
        const partial = buildLiveWordTimings(frags, total);
        if (partial.length) sse({ partialTimings: partial });
      },
      onDone: (reason, n, { transcriptFragments, totalBytes }) => {
        const wordTimings = buildLiveWordTimings(transcriptFragments, totalBytes);
        log.info(
          'Live TTS',
          `Stream done (${ms()}) | ${n} chunks | reason: ${reason} | voice: ${voice} | ${wordTimings.length} words from ${transcriptFragments.length} fragments`
        );
        log.info(
          'Live TTS',
          `[Frag] Summary: ${transcriptFragments.length} frags | stamps=[${transcriptFragments.map((f) => `${(f.audioBytesBefore / 48000).toFixed(2)}s`).join(',')}] | totalBytes=${totalBytes} (${(totalBytes / 48000).toFixed(2)}s)`
        );
        if (wordTimings.length > 0) {
          log.info(
            'Live TTS',
            `[WordTimings] first=${wordTimings[0].word}@${wordTimings[0].start.toFixed(2)}-${wordTimings[0].end.toFixed(2)}s | last=${wordTimings[wordTimings.length - 1].word}@${wordTimings[wordTimings.length - 1].start.toFixed(2)}-${wordTimings[wordTimings.length - 1].end.toFixed(2)}s`
          );
        }
        sse({ done: true, chunks: n, reason, ...(wordTimings.length ? { wordTimings } : {}) });
        try {
          res.end();
        } catch {}
      },
      onFail: (err, n) => {
        log.error('Live TTS', `Stream failed (${ms()}): ${err.message} | ${n} chunks`);
        sse({ error: err.message });
        try {
          res.end();
        } catch {}
      },
    });

    // If the listener navigates away / closes the tab, stop the upstream session.
    res.on('close', () => cancel());
    return;
  }

  // ── Buffering path (legacy/iOS/safety): collect all chunks, return one blob ──
  const chunks = [];
  runSession({
    maxMs: WS_MAX_BUFFER,
    onChunk: (b64) => chunks.push(b64),
    onDone: (_reason, _chunkCount, { transcriptFragments, totalBytes }) => {
      if (!chunks.length) {
        if (!res.headersSent)
          res.status(500).json({ error: 'No audio data received from Live API' });
        return;
      }
      // Decode each base64 chunk to binary, concat, re-encode. A plain string join
      // is wrong when chunks carry base64 padding ('=') in the middle.
      const combined = Buffer.concat(chunks.map((b64) => Buffer.from(b64, 'base64')));
      const wordTimings = buildLiveWordTimings(transcriptFragments, combined.length);
      log.info(
        'Live TTS',
        `Done (${ms()}) | ${chunks.length} chunks | ${combined.length} bytes PCM | voice: ${voice} | Word timings: ${wordTimings.length} words from ${transcriptFragments.length} fragments`
      );
      res.json({
        audioData: combined.toString('base64'),
        ...(wordTimings.length ? { wordTimings } : {}),
      });
    },
    onFail: (err) => {
      log.error('Live TTS', `Failed: ${err.message}`);
      if (!res.headersSent) res.status(500).json({ error: `Live TTS failed: ${err.message}` });
    },
  });
});

// ═══════════════════════════════════════════════════════════════
// DESIGN REVIEW API
// ═══════════════════════════════════════════════════════════════

// Helper: check if design_items table exists (graceful fallback if migration hasn't run)
async function designTablesExist() {
  try {
    await pool.query('SELECT 1 FROM design_items LIMIT 0');
    return true;
  } catch {
    return false;
  }
}

// ── OG Image: SVG-based share card for social link previews ─────────────
// GET /api/poems/:id/og-image — returns an SVG image for Open Graph previews
// TTS Lab — dev-only experiment page (relaxed CSP for inline scripts)
app.get('/tts-lab', (_req, res) => {
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; connect-src 'self' https://poetry-bil-araby-2mb0.onrender.com; media-src blob:"
  );
  res.type('html').send(loadLabHtml());
});

// Enjoyability Lab — dev-only experiment page (relaxed CSP for inline scripts).
// Gated on ENABLE_DEV_LAB so it 404s in prod (env unset) and isn't publicly reachable;
// set ENABLE_DEV_LAB=1 locally to use it. (Its "Hear it" calls the already-public
// /api/ai/live-tts; the gate hides the dev page itself, not that endpoint.)
app.get('/enjoyability', (_req, res) => {
  if (!process.env.ENABLE_DEV_LAB) return res.status(404).send('Not found');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; connect-src 'self' https://poetry-bil-araby-2mb0.onrender.com; media-src blob:"
  );
  res.type('html').send(loadEnjoyabilityHtml());
});

// ── Saved-poems curation (LOCAL DEV ONLY) ──────────────────────────────────
// Powers the "Saved" tab of the Enjoyability Lab. Gated on SAVED_CURATION_EMAIL,
// which is set only in a local .env (never on Render), so these destructive
// endpoints do not exist in production. Every query is scoped to that single
// user's own rows, so they can never touch anyone else's saves.
let _curationUid = null;
async function getCurationUid() {
  const email = process.env.SAVED_CURATION_EMAIL;
  if (!email) return null;
  if (_curationUid) return _curationUid;
  const r = await pool.query('SELECT id FROM auth.users WHERE email = $1', [email]);
  _curationUid = r.rows[0]?.id || null;
  return _curationUid;
}
const requireCuration = async (req, res, next) => {
  try {
    const uid = await getCurationUid();
    if (!uid) {
      return res.status(404).json({
        error: 'saved-poems curation disabled (set SAVED_CURATION_EMAIL in a local .env)',
      });
    }
    req.curationUid = uid;
    next();
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
};

// List the configured user's saved poems, joined with corpus data.
app.get('/api/lab/saved', requireCuration, async (req, res) => {
  try {
    const arabicExpr = hasDiacritizedColumn
      ? 'COALESCE(p.diacritized_content, p.content)'
      : 'p.content';
    const poetEn = hasPoetNameEn ? ', po.name_en AS poet_en' : '';
    const titleEn = hasTitleEn ? ', p.title_en' : '';
    // Categorization (mood/topic/motif + family + difficulty/intensity), when the layer exists.
    const catCols = hasCategorization
      ? `, p.emotional_intensity, p.accessibility_score, p.accessibility_factors, p.mood_primary, cat.cats`
      : '';
    const catJoin = hasCategorization
      ? `LEFT JOIN LATERAL (
           SELECT json_agg(json_build_object(
             'dim', d.key, 'en', cv.label_en, 'ar', cv.label_ar,
             'fam_en', f.label_en, 'fam_ar', f.label_ar, 'conf', pc.confidence
           ) ORDER BY d.sort_order, pc.confidence DESC NULLS LAST) AS cats
           FROM poem_categories pc
           JOIN category_values cv ON cv.id = pc.value_id
           JOIN category_dimensions d ON d.id = cv.dimension_id
           LEFT JOIN category_families f ON f.id = cv.family_id
           WHERE pc.poem_id = s.poem_id
         ) cat ON TRUE`
      : '';
    const r = await pool.query(
      `SELECT s.id AS saved_id, s.saved_at, s.poem_id,
              s.poet AS saved_poet, s.title AS saved_title,
              p.title AS title${titleEn},
              ${arabicExpr} AS arabic,
              po.name AS poet${poetEn}${catCols}
       FROM saved_poems s
       LEFT JOIN poems p ON p.id = s.poem_id
       LEFT JOIN poets po ON p.poet_id = po.id
       ${catJoin}
       WHERE s.user_id = $1
       ORDER BY COALESCE(po.name, s.poet, '~'), s.saved_at DESC`,
      [req.curationUid]
    );
    res.json({ count: r.rows.length, saved: r.rows });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Un-heart: delete one saved row (scoped to the user). Returns the row for undo.
app.delete('/api/lab/saved/:savedId', requireCuration, async (req, res) => {
  try {
    const r = await pool.query(
      `DELETE FROM saved_poems
       WHERE id = $1 AND user_id = $2
       RETURNING poem_id, poem_text, poet, title, english, category`,
      [req.params.savedId, req.curationUid]
    );
    if (!r.rows.length) return res.status(404).json({ error: 'not found or not yours' });
    res.json({ ok: true, deleted: r.rows[0] });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Undo a delete: re-insert the row.
app.post('/api/lab/saved/restore', requireCuration, async (req, res) => {
  try {
    const { poem_id, poem_text, poet, title, english, category } = req.body || {};
    const r = await pool.query(
      `INSERT INTO saved_poems (user_id, poem_id, poem_text, poet, title, english, category)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT DO NOTHING
       RETURNING id`,
      [
        req.curationUid,
        poem_id ?? null,
        poem_text ?? null,
        poet ?? null,
        title ?? null,
        english ?? null,
        category ?? null,
      ]
    );
    res.json({ ok: true, saved_id: r.rows[0]?.id || null });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get(
  '/api/poems/:id/og-image',
  [param('id').isInt({ min: 1 }).withMessage('Poem ID must be a positive integer'), validate],
  async (req, res) => {
    try {
      const { id } = req.params;

      const result = await pool.query(
        `
        SELECT
          p.id,
          p.title,
          ${poemContentExpr()} as arabic,
          po.name as poet,
          t.name as theme
          ${poetNameEnExpr()}
          ${titleEnExpr()}
          ${translationSelectExpr()}
        FROM poems p
        JOIN poets po ON p.poet_id = po.id
        JOIN themes t ON p.theme_id = t.id
        WHERE p.id = $1
      `,
        [id]
      );

      if (result.rows.length === 0) {
        return res.status(404).json({ error: 'Poem not found' });
      }

      const poem = formatPoem(result.rows[0]);

      // Take first 4 verses
      const verses = (poem.arabic || '')
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
        .slice(0, 4);

      // Take first 4 translation lines
      const translation = (poem.cachedTranslation || poem.english || '')
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
        .slice(0, 4);

      const poetName = poem.poetArabic || poem.poet || '';
      const title = poem.titleArabic || poem.title || '';

      // Escape XML entities
      const esc = (s) =>
        String(s || '')
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
          .replace(/'/g, '&apos;');

      // Generate SVG (1200×630 — Open Graph standard)
      const w = 1200;
      const h = 630;
      const verseY = 220;
      const verseSpacing = 45;
      const transY = verseY + verses.length * verseSpacing + 40;
      const transSpacing = 28;

      const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <defs>
    <linearGradient id="goldLine" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="rgba(197,160,89,0)" />
      <stop offset="30%" stop-color="rgba(197,160,89,0.5)" />
      <stop offset="50%" stop-color="rgba(197,160,89,0.7)" />
      <stop offset="70%" stop-color="rgba(197,160,89,0.5)" />
      <stop offset="100%" stop-color="rgba(197,160,89,0)" />
    </linearGradient>
    <style>
      /* System fonts with Arabic support — no external requests needed */
      text { font-family: 'Geeza Pro', 'Noto Naskh Arabic', 'Traditional Arabic', serif; }
    </style>
  </defs>
  <rect width="${w}" height="${h}" fill="#0c0c0e" />
  <rect x="30" y="30" width="${w - 60}" height="${h - 60}" fill="none" stroke="rgba(197,160,89,0.25)" stroke-width="1" />
  <text x="${w / 2}" y="90" text-anchor="middle" font-family="Amiri, serif" font-size="32" font-weight="700" fill="#c5a059" direction="rtl">${esc(poetName)}</text>
  <text x="${w / 2}" y="130" text-anchor="middle" font-family="Amiri, serif" font-size="20" fill="rgba(197,160,89,0.65)" direction="rtl">${esc(title)}</text>
  <rect x="120" y="155" width="${w - 240}" height="1" fill="url(#goldLine)" />
  ${verses.map((v, i) => `<text x="${w / 2}" y="${verseY + i * verseSpacing}" text-anchor="middle" font-family="Amiri, serif" font-size="28" fill="#e8e0d0" direction="rtl">${esc(v)}</text>`).join('\n  ')}
  <text x="${w / 2}" y="${transY - 10}" text-anchor="middle" font-family="serif" font-size="18" fill="rgba(197,160,89,0.4)">✦</text>
  ${translation.map((t, i) => `<text x="${w / 2}" y="${transY + 15 + i * transSpacing}" text-anchor="middle" font-family="Playfair Display, serif" font-size="16" font-style="italic" fill="rgba(232,224,208,0.5)">${esc(t)}</text>`).join('\n  ')}
  <text x="${w / 2}" y="${h - 30}" text-anchor="middle" font-family="Forum, serif" font-size="14" fill="rgba(197,160,89,0.5)">Poetry Bil-Araby  |  بالعربي</text>
</svg>`;

      res.setHeader('Content-Type', 'image/svg+xml');
      res.setHeader('Cache-Control', 'public, max-age=86400'); // Cache for 24 hours
      res.send(svg);

      log.info('OG', `Generated OG image for poem ${id}`);
    } catch (error) {
      Sentry.captureException(error);
      log.error('OG', `Error generating OG image: ${error.message}`, error.stack);
      res.status(500).json({ error: 'Internal server error' });
    }
  }
);

// GET /api/design-review/ping — lightweight liveness check (SELECT 1, no table scan)
app.get('/api/design-review/ping', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ ok: true });
  } catch (error) {
    Sentry.captureException(error);
    log.error('DesignReview', `Ping error: ${error.message}`);
    res.status(500).json({ ok: false, error: 'Internal server error' });
  }
});

// GET /api/design-review/items — list all design items
app.get('/api/design-review/items', async (req, res) => {
  try {
    if (!(await designTablesExist())) return res.json([]);
    const { component, category, active } = req.query;
    let query = 'SELECT * FROM design_items WHERE 1=1';
    const params = [];
    if (component) {
      params.push(component);
      query += ` AND component = $${params.length}`;
    }
    if (category) {
      params.push(category);
      query += ` AND category = $${params.length}`;
    }
    if (active !== undefined) {
      params.push(active === 'true');
      query += ` AND is_active = $${params.length}`;
    }
    query += ' ORDER BY component, category, item_key';
    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (error) {
    Sentry.captureException(error);
    log.error('DesignReview', `Error fetching design items: ${error.message}`);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/design-review/items/sync — bulk upsert from CATALOG (idempotent, batched)
app.post('/api/design-review/items/sync', requireApiKey, async (req, res) => {
  try {
    if (!(await designTablesExist()))
      return res.status(503).json({ error: 'Design tables not created yet' });
    const { items } = req.body;
    if (!Array.isArray(items) || items.length === 0)
      return res.status(400).json({ error: 'items must be a non-empty array' });

    // Build a single multi-row INSERT...ON CONFLICT (all values parameterized)
    const params = [];
    const valueTuples = [];
    for (let i = 0; i < items.length; i++) {
      const p = i * 10;
      params.push(
        items[i].item_key,
        items[i].name,
        items[i].component,
        items[i].category,
        items[i].file_path,
        items[i].description || null,
        items[i].generation || 1,
        items[i].iteration || null,
        items[i].source_branch || null,
        items[i].source_pr || null
      );
      valueTuples.push(
        '($' +
          (p + 1) +
          ', $' +
          (p + 2) +
          ', $' +
          (p + 3) +
          ', $' +
          (p + 4) +
          ', $' +
          (p + 5) +
          ', $' +
          (p + 6) +
          ', $' +
          (p + 7) +
          ', $' +
          (p + 8) +
          ', $' +
          (p + 9) +
          ', $' +
          (p + 10) +
          ')'
      );
    }

    const sql =
      'INSERT INTO design_items (item_key, name, component, category, file_path, description, generation, iteration, source_branch, source_pr) ' +
      'VALUES ' +
      valueTuples.join(', ') +
      ' ' +
      'ON CONFLICT (item_key) DO UPDATE SET ' +
      'name = EXCLUDED.name, component = EXCLUDED.component, category = EXCLUDED.category, ' +
      'file_path = EXCLUDED.file_path, description = EXCLUDED.description, generation = EXCLUDED.generation, ' +
      'iteration = EXCLUDED.iteration, source_branch = EXCLUDED.source_branch, source_pr = EXCLUDED.source_pr, updated_at = now()';
    await pool.query(sql, params); // lgtm[js/sql-injection] - valueTuples contain only $N placeholders, all user data is in params

    res.json({ upserted: items.length, total: items.length });
  } catch (error) {
    Sentry.captureException(error);
    log.error('DesignReview', `Error syncing design items: ${error.message}`);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/design-review/sessions — list review sessions (supports ?status=, ?reviewer=, ?from=, ?to=, ?commit_sha= filters)
app.get('/api/design-review/sessions', async (req, res) => {
  try {
    if (!(await designTablesExist())) return res.json([]);
    const { status, reviewer, from, to, commit_sha } = req.query;
    let query = 'SELECT * FROM design_review_sessions';
    const params = [];
    const clauses = [];
    if (status) {
      params.push(status);
      clauses.push(`status = $${params.length}`);
    }
    if (reviewer) {
      params.push(reviewer);
      clauses.push(`reviewer = $${params.length}`);
    }
    if (from) {
      params.push(from);
      clauses.push(`created_at >= $${params.length}`);
    }
    if (to) {
      params.push(to);
      clauses.push(`created_at <= $${params.length}`);
    }
    if (commit_sha) {
      params.push(commit_sha);
      clauses.push(`commit_sha = $${params.length}`);
    }
    if (clauses.length) query += ' WHERE ' + clauses.join(' AND ');
    query += ' ORDER BY created_at DESC';
    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (error) {
    Sentry.captureException(error);
    log.error('DesignReview', `Error fetching sessions: ${error.message}`);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/design-review/sessions/:id — fetch a single session by ID
app.get('/api/design-review/sessions/:id', async (req, res) => {
  try {
    if (!(await designTablesExist()))
      return res.status(404).json({ error: 'Design tables not created yet' });
    const { id } = req.params;
    const result = await pool.query('SELECT * FROM design_review_sessions WHERE id = $1', [id]);
    if (result.rows.length === 0) return res.status(404).json({ error: 'Session not found' });
    res.json(result.rows[0]);
  } catch (error) {
    Sentry.captureException(error);
    log.error('DesignReview', `Error fetching session: ${error.message}`);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/design-review/sessions — create new review session
app.post('/api/design-review/sessions', requireApiKey, async (req, res) => {
  try {
    if (!(await designTablesExist()))
      return res.status(503).json({ error: 'Design tables not created yet' });
    const { reviewer, branch, commit_sha, total_designs } = req.body;

    // Calculate next round number
    const roundResult = await pool.query(
      'SELECT COALESCE(MAX(round_number), 0) + 1 as next_round FROM design_review_sessions'
    );
    const round_number = roundResult.rows[0].next_round;

    const result = await pool.query(
      `
      INSERT INTO design_review_sessions (reviewer, branch, commit_sha, round_number, total_designs)
      VALUES ($1, $2, $3, $4, $5)
      RETURNING *
    `,
      [reviewer || 'owner', branch || null, commit_sha || null, round_number, total_designs || 0]
    );
    res.status(201).json(result.rows[0]);
  } catch (error) {
    Sentry.captureException(error);
    log.error('DesignReview', `Error creating session: ${error.message}`);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PATCH /api/design-review/sessions/:id — complete session, add notes
app.patch('/api/design-review/sessions/:id', requireApiKey, async (req, res) => {
  try {
    if (!(await designTablesExist()))
      return res.status(503).json({ error: 'Design tables not created yet' });
    const { id } = req.params;
    const { status, notes, reviewed_count, reviewer } = req.body;
    const sets = [];
    const params = [id];
    if (status !== undefined) {
      params.push(status);
      sets.push(`status = $${params.length}`);
    }
    if (notes !== undefined) {
      params.push(notes);
      sets.push(`notes = $${params.length}`);
    }
    if (reviewed_count !== undefined) {
      params.push(reviewed_count);
      sets.push(`reviewed_count = $${params.length}`);
    }
    if (reviewer !== undefined) {
      params.push(reviewer);
      sets.push(`reviewer = $${params.length}`);
    }
    if (status === 'completed') sets.push('completed_at = now()');
    if (sets.length === 0) return res.status(400).json({ error: 'No fields to update' });

    const result = await pool.query(
      `UPDATE design_review_sessions SET ${sets.join(', ')} WHERE id = $1 RETURNING *`,
      params
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'Session not found' });
    res.json(result.rows[0]);
  } catch (error) {
    Sentry.captureException(error);
    log.error('DesignReview', `Error updating session: ${error.message}`);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/design-review/sessions/:id/verdicts — get verdicts for a session
app.get('/api/design-review/sessions/:id/verdicts', async (req, res) => {
  try {
    if (!(await designTablesExist())) return res.json([]);
    const { id } = req.params;
    const result = await pool.query(
      'SELECT * FROM design_verdicts WHERE session_id = $1 ORDER BY created_at',
      [id]
    );
    res.json(result.rows);
  } catch (error) {
    Sentry.captureException(error);
    log.error('DesignReview', `Error fetching verdicts: ${error.message}`);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/design-review/sessions/:id/verdicts — bulk submit/update verdicts (batched)
app.post('/api/design-review/sessions/:id/verdicts', requireApiKey, async (req, res) => {
  try {
    if (!(await designTablesExist()))
      return res.status(503).json({ error: 'Design tables not created yet' });
    const { id } = req.params;
    const { verdicts } = req.body;
    if (!Array.isArray(verdicts))
      return res.status(400).json({ error: 'verdicts must be an array' });

    // Resolve all item_keys to item records in a single query
    const keys = verdicts.filter((v) => v.item_key && !v.item_id).map((v) => v.item_key);
    const keyMap = Object.create(null);
    if (keys.length > 0) {
      const keyResult = await pool.query(
        'SELECT id, item_key, name, component, category, generation FROM design_items WHERE item_key = ANY($1)',
        [keys]
      );
      keyResult.rows.forEach((r) => {
        keyMap[r.item_key] = r;
      });
    }

    // Build batch of resolved verdicts
    const resolved = [];
    for (const v of verdicts) {
      const item_id = v.item_id || keyMap[v.item_key]?.id;
      if (!item_id) continue;
      const lookup = keyMap[v.item_key];
      resolved.push({
        session_id: id,
        item_id,
        item_key: v.item_key,
        verdict: v.verdict,
        comment: v.comment || null,
        priority: v.priority || 0,
        tags: v.tags || null,
        design_name: v.design_name || lookup?.name || null,
        component: v.component || lookup?.component || null,
        category: v.category || lookup?.category || null,
        generation: v.generation ?? lookup?.generation ?? null,
        position_in_filter: v.position_in_filter ?? null,
        total_in_filter: v.total_in_filter ?? null,
        position_in_session: v.position_in_session ?? null,
        total_in_session: v.total_in_session ?? null,
        component_tags: v.component_tags || null,
      });
    }

    if (resolved.length > 0) {
      // Single multi-row INSERT...ON CONFLICT (all values parameterized)
      const COLS_PER_ROW = 16;
      const params = [];
      const valueTuples = [];
      for (let i = 0; i < resolved.length; i++) {
        const p = i * COLS_PER_ROW;
        const r = resolved[i];
        params.push(
          r.session_id,
          r.item_id,
          r.item_key,
          r.verdict,
          r.comment,
          r.priority,
          r.tags,
          r.design_name,
          r.component,
          r.category,
          r.generation,
          r.position_in_filter,
          r.total_in_filter,
          r.position_in_session,
          r.total_in_session,
          r.component_tags
        );
        const placeholders = Array.from({ length: COLS_PER_ROW }, (_, j) => '$' + (p + j + 1)).join(
          ', '
        );
        valueTuples.push('(' + placeholders + ')');
      }

      const sql =
        'INSERT INTO design_verdicts (session_id, item_id, item_key, verdict, comment, priority, tags, ' +
        'design_name, component, category, generation, position_in_filter, total_in_filter, position_in_session, total_in_session, component_tags) ' +
        'VALUES ' +
        valueTuples.join(', ') +
        ' ' +
        'ON CONFLICT (session_id, item_id) DO UPDATE SET ' +
        'verdict = EXCLUDED.verdict, comment = EXCLUDED.comment, priority = EXCLUDED.priority, tags = EXCLUDED.tags, ' +
        'design_name = EXCLUDED.design_name, component = EXCLUDED.component, category = EXCLUDED.category, generation = EXCLUDED.generation, ' +
        'position_in_filter = EXCLUDED.position_in_filter, total_in_filter = EXCLUDED.total_in_filter, ' +
        'position_in_session = EXCLUDED.position_in_session, total_in_session = EXCLUDED.total_in_session, ' +
        'component_tags = EXCLUDED.component_tags, updated_at = now()';
      await pool.query(sql, params); // lgtm[js/sql-injection] - valueTuples contain only $N placeholders, all user data is in params
    }

    // Update session reviewed count
    const countResult = await pool.query(
      'SELECT COUNT(*) FROM design_verdicts WHERE session_id = $1',
      [id]
    );
    await pool.query('UPDATE design_review_sessions SET reviewed_count = $1 WHERE id = $2', [
      parseInt(countResult.rows[0].count),
      id,
    ]);

    res.json({ saved: resolved.length, total: verdicts.length });
  } catch (error) {
    Sentry.captureException(error);
    log.error('DesignReview', `Error saving verdicts: ${error.message}`);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/design-review/summary — aggregated stats
app.get('/api/design-review/summary', async (req, res) => {
  try {
    if (!(await designTablesExist()))
      return res.json({ total_items: 0, sessions: 0, verdicts: {} });

    const items = await pool.query('SELECT COUNT(*) FROM design_items WHERE is_active = true');
    const sessions = await pool.query('SELECT COUNT(*) FROM design_review_sessions');
    const latestSession = await pool.query(
      `SELECT id, round_number, status FROM design_review_sessions ORDER BY
        CASE WHEN status = 'completed' AND reviewed_count > 0 THEN 0
             WHEN reviewed_count > 0 THEN 1
             ELSE 2 END,
        round_number DESC LIMIT 1`
    );

    let verdictCounts = { keep: 0, discard: 0, skip: 0, revisit: 0, unreviewed: 0 };
    if (latestSession.rows.length > 0) {
      const vc = await pool.query(
        `SELECT verdict, COUNT(*) as count FROM design_verdicts WHERE session_id = $1 GROUP BY verdict`,
        [latestSession.rows[0].id]
      );
      vc.rows.forEach((r) => {
        verdictCounts[r.verdict] = parseInt(r.count);
      });
      verdictCounts.unreviewed =
        parseInt(items.rows[0].count) - vc.rows.reduce((s, r) => s + parseInt(r.count), 0);
    } else {
      verdictCounts.unreviewed = parseInt(items.rows[0].count);
    }

    res.json({
      total_items: parseInt(items.rows[0].count),
      sessions: parseInt(sessions.rows[0].count),
      latest_session: latestSession.rows[0] || null,
      verdicts: verdictCounts,
    });
  } catch (error) {
    Sentry.captureException(error);
    log.error('DesignReview', `Error fetching summary: ${error.message}`);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/design-review/claude-context — structured JSON for Claude agent consumption
app.get('/api/design-review/claude-context', async (req, res) => {
  try {
    if (!(await designTablesExist())) return res.json({ items: [], sessions: [], verdicts: [] });
    const { round, component, verdict } = req.query;

    // Get session
    let sessionQuery = 'SELECT * FROM design_review_sessions';
    const sessionParams = [];
    if (round === 'latest') {
      sessionQuery += ` ORDER BY
        CASE WHEN status = 'completed' AND reviewed_count > 0 THEN 0
             WHEN reviewed_count > 0 THEN 1
             ELSE 2 END,
        round_number DESC LIMIT 1`;
    } else if (round) {
      sessionParams.push(parseInt(round));
      sessionQuery += ' WHERE round_number = $1';
    } else {
      sessionQuery += ' ORDER BY created_at DESC';
    }
    const sessions = await pool.query(sessionQuery, sessionParams);

    // Get items
    let itemQuery = 'SELECT * FROM design_items WHERE is_active = true';
    const itemParams = [];
    if (component) {
      itemParams.push(component);
      itemQuery += ` AND component = $${itemParams.length}`;
    }
    itemQuery += ' ORDER BY component, category, item_key';
    const items = await pool.query(itemQuery, itemParams);

    // Get verdicts for relevant sessions
    let verdicts = [];
    if (sessions.rows.length > 0) {
      const sessionIds = sessions.rows.map((s) => s.id);
      let vQuery = `SELECT v.*, s.round_number FROM design_verdicts v
        JOIN design_review_sessions s ON v.session_id = s.id
        WHERE v.session_id = ANY($1)`;
      const vParams = [sessionIds];
      if (verdict) {
        vParams.push(verdict);
        vQuery += ` AND v.verdict = $${vParams.length}`;
      }
      vQuery += ' ORDER BY s.round_number, v.item_key';
      const vResult = await pool.query(vQuery, vParams);
      verdicts = vResult.rows;
    }

    // Build evolution map (item_key -> [{round, verdict, comment, ...metadata}])
    const evolution = {};
    verdicts.forEach((v) => {
      if (!evolution[v.item_key]) evolution[v.item_key] = [];
      evolution[v.item_key].push({
        round: v.round_number,
        verdict: v.verdict,
        comment: v.comment,
        tags: v.tags,
        date: v.created_at,
        design_name: v.design_name,
        component: v.component,
        category: v.category,
        generation: v.generation,
        component_tags: v.component_tags,
        position_in_filter: v.position_in_filter,
        total_in_filter: v.total_in_filter,
        position_in_session: v.position_in_session,
        total_in_session: v.total_in_session,
      });
    });

    // Fetch feedback actions (wrapped in try/catch for backwards compat)
    let feedbackActions = [];
    if (sessions.rows.length > 0) {
      try {
        const sessionIds = sessions.rows.map((s) => s.id);
        const faResult = await pool.query(
          'SELECT * FROM design_feedback_actions WHERE session_id = ANY($1) ORDER BY created_at',
          [sessionIds]
        );
        feedbackActions = faResult.rows;
      } catch (e) {
        log.debug('DesignReview', `feedback_actions query skipped: ${e.message}`);
      }
    }

    res.json({
      items: items.rows,
      sessions: sessions.rows,
      verdicts,
      evolution,
      feedback_actions: feedbackActions,
      summary: {
        total_items: items.rows.length,
        reviewed: verdicts.length,
        by_verdict: verdicts.reduce((acc, v) => {
          acc[v.verdict] = (acc[v.verdict] || 0) + 1;
          return acc;
        }, {}),
      },
    });
  } catch (error) {
    Sentry.captureException(error);
    log.error('DesignReview', `Error building claude context: ${error.message}`);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/design-review/feedback-actions — bulk save feedback actions
const VALID_ACTION_TYPES = new Set([
  'css_change',
  'layout_change',
  'animation_change',
  'component_change',
  'typography_change',
  'color_change',
  'responsive_fix',
  'accessibility_fix',
  'new_variant',
  'removal',
  'no_action',
  'deferred',
]);

app.post('/api/design-review/feedback-actions', requireApiKey, async (req, res) => {
  try {
    if (!(await designTablesExist()))
      return res.status(503).json({ error: 'Design tables not created yet' });
    const { actions } = req.body;
    if (!Array.isArray(actions) || actions.length === 0)
      return res.status(400).json({ error: 'actions must be a non-empty array' });

    // Validate action_type values
    for (const a of actions) {
      if (!a.action_type || !VALID_ACTION_TYPES.has(a.action_type)) {
        return res.status(400).json({ error: `Invalid action_type: ${a.action_type}` });
      }
      if (!a.session_id) {
        return res.status(400).json({ error: 'session_id is required for each action' });
      }
    }

    const COLS = 7;
    const params = [];
    const valueTuples = [];
    for (let i = 0; i < actions.length; i++) {
      const p = i * COLS;
      const a = actions[i];
      params.push(
        a.verdict_id || null,
        a.session_id,
        a.item_key || null,
        a.action_type,
        a.action_description || null,
        a.file_path || null,
        a.commit_sha || null
      );
      const placeholders = Array.from({ length: COLS }, (_, j) => '$' + (p + j + 1)).join(', ');
      valueTuples.push('(' + placeholders + ')');
    }

    const sql =
      'INSERT INTO design_feedback_actions (verdict_id, session_id, item_key, action_type, action_description, file_path, commit_sha) ' +
      'VALUES ' +
      valueTuples.join(', ') +
      ' RETURNING id';
    const result = await pool.query(sql, params);

    res.json({ saved: result.rows.length });
  } catch (error) {
    Sentry.captureException(error);
    log.error('DesignReview', `Error saving feedback actions: ${error.message}`);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/design-review/feedback-actions — query feedback actions with filters
app.get('/api/design-review/feedback-actions', async (req, res) => {
  try {
    if (!(await designTablesExist())) return res.json([]);
    const { session_id, verdict_id, item_key, action_type } = req.query;

    let sql = 'SELECT * FROM design_feedback_actions WHERE 1=1';
    const params = [];
    if (session_id) {
      params.push(session_id);
      sql += ` AND session_id = $${params.length}`;
    }
    if (verdict_id) {
      params.push(verdict_id);
      sql += ` AND verdict_id = $${params.length}`;
    }
    if (item_key) {
      params.push(item_key);
      sql += ` AND item_key = $${params.length}`;
    }
    if (action_type) {
      params.push(action_type);
      sql += ` AND action_type = $${params.length}`;
    }
    sql += ' ORDER BY created_at DESC';

    const result = await pool.query(sql, params);
    res.json(result.rows);
  } catch (error) {
    Sentry.captureException(error);
    log.error('DesignReview', `Error fetching feedback actions: ${error.message}`);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PATCH /api/design-review/feedback-actions/:id — update a feedback action (e.g., mark as applied)
app.patch('/api/design-review/feedback-actions/:id', requireApiKey, async (req, res) => {
  try {
    if (!(await designTablesExist()))
      return res.status(503).json({ error: 'Design tables not created yet' });
    const { id } = req.params;
    const { applied, action_type, action_description, file_path, commit_sha } = req.body;

    const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!UUID_RE.test(id)) return res.status(400).json({ error: 'Invalid feedback action id' });

    if (action_type && !VALID_ACTION_TYPES.has(action_type)) {
      return res.status(400).json({ error: `Invalid action_type: ${action_type}` });
    }

    const sets = [];
    const params = [];
    if (applied !== undefined) {
      params.push(applied);
      sets.push(`applied = $${params.length}`);
    }
    if (action_type) {
      params.push(action_type);
      sets.push(`action_type = $${params.length}`);
    }
    if (action_description !== undefined) {
      params.push(action_description);
      sets.push(`action_description = $${params.length}`);
    }
    if (file_path !== undefined) {
      params.push(file_path);
      sets.push(`file_path = $${params.length}`);
    }
    if (commit_sha !== undefined) {
      params.push(commit_sha);
      sets.push(`commit_sha = $${params.length}`);
    }

    if (sets.length === 0) return res.status(400).json({ error: 'No fields to update' });

    params.push(id);
    const sql = `UPDATE design_feedback_actions SET ${sets.join(', ')} WHERE id = $${params.length} RETURNING *`;
    const result = await pool.query(sql, params);

    if (result.rows.length === 0)
      return res.status(404).json({ error: 'Feedback action not found' });
    res.json(result.rows[0]);
  } catch (error) {
    Sentry.captureException(error);
    log.error('DesignReview', `Error updating feedback action: ${error.message}`);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ═══════════════════════════════════════════════════════════════
// BUG REPORTS
// ═══════════════════════════════════════════════════════════════

const execFileAsync = promisify(execFile);
const renderGitHubCli = resolve('.render-bin/gh');

async function createGitHubIssue(report, truncatedLogs, reportId) {
  const token = process.env.GITHUB_TOKEN_SUBMIT_BUG;
  const repo = process.env.GITHUB_REPO || 'lesmartiepants/poetry-bil-araby';
  if (!token) return null;

  const poemInfo = report.poem
    ? `**Poem:** ${report.poem.title || 'untitled'} — ${report.poem.poet || 'unknown'} (ID: ${report.poem.id || 'n/a'})${report.poem.line ? ` · line ${report.poem.line}` : ''}${report.poem.voice ? ` · ${report.poem.voice}` : ''}`
    : 'No poem context';

  const stateInfo = report.appState
    ? [
        report.appState.mode && `Mode: ${report.appState.mode}`,
        report.appState.theme && `Theme: ${report.appState.theme}`,
        report.appState.font && `Font: ${report.appState.font}`,
        report.appState.textSize && `Text size: ${report.appState.textSize}`,
      ]
        .filter(Boolean)
        .join(', ')
    : 'No app state';

  const logsSection =
    truncatedLogs.length > 0
      ? `<details><summary>Client logs (${Math.min(truncatedLogs.length, 20)} of ${truncatedLogs.length} entries)</summary>\n\n\`\`\`json\n${JSON.stringify(truncatedLogs.slice(-20), null, 2)}\n\`\`\`\n</details>`
      : 'No client logs attached';

  const envSection = [
    report.screenSize && `Screen: ${report.screenSize}`,
    report.language && `Language: ${report.language}`,
    report.online !== undefined && `Online: ${report.online}`,
    report.referrer && `Referrer: ${report.referrer}`,
    report.featureFlags && `Feature flags: \`${JSON.stringify(report.featureFlags)}\``,
  ]
    .filter(Boolean)
    .join(' | ');

  const body = [
    `## User Bug Report`,
    ``,
    report.url && `**URL:** ${report.url}`,
    `**Description:** ${report.description || '_No description provided_'}`,
    ``,
    poemInfo,
    `**App state:** ${stateInfo}`,
    report.userAgent && `**User agent:** \`${report.userAgent}\``,
    `**Submitted:** ${report.timestamp}`,
    reportId && `**Saved report:** \`bug_reports/${reportId}\``,
    envSection && ``,
    envSection && `### Environment`,
    envSection && envSection,
    ``,
    logsSection,
    ``,
    `---`,
    `_Auto-created from in-app bug report button_`,
  ]
    .filter((line) => line !== false && line !== null)
    .join('\n');

  const title = report.description
    ? `[Bug Report] ${report.description.slice(0, 80)}`
    : `[Bug Report] User-submitted from debug console`;

  try {
    const resp = await fetch(`https://api.github.com/repos/${repo}/issues`, {
      method: 'POST',
      signal: AbortSignal.timeout(8000),
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        title,
        body,
        labels: ['bug', 'user-reported'],
      }),
    });

    if (!resp.ok) {
      const errText = await resp.text();
      log.error('BugReport', `GitHub issue creation failed: ${resp.status} ${errText}`);
      return null;
    }

    const issue = await resp.json();
    log.info('BugReport', `GitHub issue created: #${issue.number}`, { url: issue.html_url });
    return { number: issue.number, repo };
  } catch (e) {
    Sentry.captureException(e);
    log.error('BugReport', `GitHub issue creation error: ${e.message}`);
    return null;
  }
}

// Use GitHub's native attachment upload after creating the issue. An upload
// failure leaves the original issue available without risking a duplicate.
async function attachGitHubScreenshot(issue, screenshot) {
  let directory;
  try {
    directory = await mkdtemp(resolve(tmpdir(), 'qafiyah-bug-report-'));
    const image = resolve(directory, 'app-screenshot.jpg');
    await writeFile(
      image,
      Buffer.from(screenshot.slice('data:image/jpeg;base64,'.length), 'base64'),
      { mode: 0o600 }
    );
    await execFileAsync(
      process.env.GITHUB_CLI_PATH || (existsSync(renderGitHubCli) ? renderGitHubCli : 'gh'),
      [
        'issue',
        'edit',
        String(issue.number),
        '--repo',
        issue.repo,
        '--attach',
        `${image}#App screenshot`,
      ],
      {
        timeout: 12000,
        env: {
          PATH: process.env.PATH,
          HOME: process.env.HOME,
          GH_TOKEN: process.env.GITHUB_TOKEN_SUBMIT_BUG,
          GH_PROMPT_DISABLED: '1',
          GH_NO_UPDATE_NOTIFIER: '1',
          GH_NO_EXTENSION_UPDATE_NOTIFIER: '1',
        },
      }
    );
    return true;
  } catch (error) {
    log.error(
      'BugReport',
      `GitHub screenshot attachment failed for #${issue.number} (${error.code ?? error.signal ?? 'unknown error'})`
    );
    return false;
  } finally {
    if (directory) {
      await rm(directory, { recursive: true, force: true }).catch(() => {
        log.error('BugReport', `Could not remove the temporary screenshot for #${issue.number}`);
      });
    }
  }
}

app.post(
  '/api/bug-reports',
  rateLimit({ windowMs: 60_000, max: 10, standardHeaders: true, legacyHeaders: false }),
  async (req, res) => {
    try {
      const {
        description,
        logs: clientLogs,
        timestamp,
        userAgent,
        poem,
        appState,
        url,
        screenSize,
        language,
        online,
        referrer,
        featureFlags,
        screenshot,
        shareScreenshotPublicly,
      } = req.body;

      // Basic validation
      if (!timestamp) {
        return res.status(400).json({ error: 'Missing required field: timestamp' });
      }
      if (
        screenshot !== undefined &&
        (typeof screenshot !== 'string' ||
          screenshot.length > 250_000 ||
          !/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(screenshot))
      ) {
        return res.status(400).json({ error: 'Invalid screenshot attachment' });
      }

      const truncatedLogs = Array.isArray(clientLogs) ? clientLogs.slice(-200) : [];

      const report = {
        description: typeof description === 'string' ? description.slice(0, 1000) : '',
        logsCount: truncatedLogs.length,
        timestamp,
        userAgent: typeof userAgent === 'string' ? userAgent.slice(0, 500) : '',
        poem: poem
          ? {
              id: poem.id,
              poet: poem.poet,
              title: poem.title,
              line: Number.isInteger(poem.line) && poem.line > 0 ? poem.line : null,
              voice: typeof poem.voice === 'string' ? poem.voice.slice(0, 80) : null,
            }
          : null,
        appState: appState
          ? {
              mode: appState.mode,
              theme: appState.theme,
              font: appState.font,
              textSize: Number.isInteger(appState.textSize) ? appState.textSize : null,
            }
          : null,
        url: typeof url === 'string' ? url.slice(0, 2000) : null,
        screenSize: typeof screenSize === 'string' ? screenSize.slice(0, 20) : null,
        language: typeof language === 'string' ? language.slice(0, 20) : null,
        online: typeof online === 'boolean' ? online : null,
        referrer: typeof referrer === 'string' ? referrer.slice(0, 2000) : null,
        featureFlags: featureFlags && typeof featureFlags === 'object' ? featureFlags : null,
      };

      log.info('BugReport', `New bug report submitted`, report);

      // Log truncated client logs at debug level
      if (truncatedLogs.length > 0) {
        log.debug('BugReport', `Client logs (${truncatedLogs.length} entries)`, truncatedLogs);
      }

      let reportId = null;
      try {
        const { rows } = await pool.query(
          `INSERT INTO bug_reports (description, logs, timestamp, user_agent, poem_id, poem_poet, poem_title, app_mode, app_theme, app_font, url, screen_size, language, online, referrer, feature_flags)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16) RETURNING id`,
          [
            report.description,
            JSON.stringify(truncatedLogs),
            report.timestamp,
            report.userAgent,
            /^\d+$/.test(String(report.poem?.id)) && Number(report.poem.id) <= 2147483647
              ? Number(report.poem.id)
              : null,
            report.poem?.poet || null,
            report.poem?.title || null,
            report.appState?.mode || null,
            report.appState?.theme || null,
            report.appState?.font || null,
            report.url,
            report.screenSize,
            report.language,
            report.online,
            report.referrer,
            report.featureFlags ? JSON.stringify(report.featureFlags) : null,
          ]
        );
        reportId = rows[0].id;
        log.info('BugReport', `Saved report #${reportId} to database`);
      } catch (dbErr) {
        // Storage failure is non-fatal because the report was already logged.
        log.error('BugReport', `Bug report storage failed: ${dbErr.message}`);
      }

      const issue = await createGitHubIssue(report, truncatedLogs, reportId);
      const issueNumber = issue?.number;
      // Earlier clients could send an image intended only for private storage.
      const screenshotAttached = Boolean(
        issue &&
        screenshot &&
        shareScreenshotPublicly === true &&
        (await attachGitHubScreenshot(issue, screenshot))
      );
      if (reportId && issueNumber) {
        try {
          await pool.query('UPDATE bug_reports SET github_issue_number = $1 WHERE id = $2', [
            issueNumber,
            reportId,
          ]);
        } catch (dbErr) {
          log.error(
            'BugReport',
            `Could not link report #${reportId} to GitHub #${issueNumber}: ${dbErr.message}`
          );
        }
      }

      res.status(201).json({
        success: true,
        message: 'Bug report submitted',
        reportSaved: reportId !== null,
        ...(issueNumber && { githubIssue: issueNumber }),
        ...(screenshot && { screenshotAttached, screenshotSaved: screenshotAttached }),
      });
    } catch (error) {
      Sentry.captureException(error);
      log.error('BugReport', `Error processing bug report: ${error.message}`);
      res.status(500).json({ error: 'Internal server error' });
    }
  }
);

// ReDesign2 (web/ at /new): its own /api/v2 endpoints, see server/redesign2.js.
const redesign2 = registerRedesign2(app, {
  pool,
  log,
  contentExpr: poemContentExpr,
  servingFilters,
  gemini: (kind, input) => geminiText(kind, input, (problem) => log.error('V2', problem)),
  tts: geminiTts,
});

// Sentry Express error handler (must be after all routes)
if (process.env.SENTRY_DSN) {
  Sentry.setupExpressErrorHandler(app);
}

// Export app for testing
export { app, pool };

// Test-only hooks. The categorization layer is normally initialized from the
// live DB in checkCategorizationSupport() (invoked from the SELECT NOW()
// callback, which never fires under the mocked pool). These let the test suite
// exercise the enabled path deterministically. Not used by production code.
export const __test = {
  // Resolves when startup capability detection has settled. Only meaningful
  // against a real pool; under the mocked pool the probe callback never fires
  // and this stays pending forever, so don't await it there.
  ready: capabilitiesReady,
  // Drive the real startup detection with a mocked pool (proves the dimension
  // set is READ FROM the DB, not hardcoded).
  checkCategorizationSupport,
  // Or set state directly.
  setCategorizationState(enabled, dimensions = []) {
    hasCategorization = !!enabled;
    categorizationDimensions = Array.isArray(dimensions) ? dimensions : [];
    // Every categorization test goes through here, so this is the seam where
    // the taxonomy cache gets dropped. Without it the first test in a file
    // warms the cache and every later one silently asserts against ITS payload
    // instead of its own mock — a failure mode that looks like a broken query.
    __test.resetCategoriesCache();
  },
  /** Drop the /api/categories caches (base payload + scoped LRU). */
  resetCategoriesCache() {
    categoriesBase = null;
    categoriesBaseInflight = null;
    scopeCache.clear();
  },
  /**
   * The scoped LRU, for testing its bound directly. Driving eviction through
   * HTTP would need 65 requests and trip the rate limiter, and boundedness is a
   * property of this Map rather than of the route.
   */
  scopeCache: {
    max: SCOPE_CACHE_MAX,
    size: () => scopeCache.size,
    keys: () => [...scopeCache.keys()],
    set: scopeCacheSet,
    get: scopeCacheGet,
    key: scopeCacheKey,
  },
  getCategorizationState() {
    return { hasCategorization, categorizationDimensions: [...categorizationDimensions] };
  },
};

// Only start server if this file is run directly (not imported)
// Use fileURLToPath for cross-platform compatibility (Windows/Unix)
const currentFile = fileURLToPath(import.meta.url);
const mainFile = resolve(process.argv[1]);
if (currentFile === mainFile) {
  const server = app.listen(PORT, () => {
    log.info('Server', `Poetry API running on http://localhost:${PORT}`);
    log.info(
      'Server',
      `Health: http://localhost:${PORT}/api/health | Poems: http://localhost:${PORT}/api/poems/random`
    );
    log.info('Server', `Logging: enabled=${LOG_ENABLED}, debug=${LOG_DEBUG}`);
    log.info('Server', 'Serving filters', SERVING);
    // Slow background pass that gives every stored recitation word cues (also the backfill). Off in tests and TTS_FAKE.
    startAlignmentSweeper({
      pool,
      contentExpr: poemContentExpr,
      splitLines,
      queue: redesign2.alignQueue,
      log,
    });
  });

  // Keep-alive mechanism to prevent Render free tier from sleeping (15 min idle timeout)
  // Self-ping with randomized interval (9-13 min) to prevent synchronized load
  let keepAliveTimeout = null;

  if (process.env.NODE_ENV === 'production') {
    // Wait 30 seconds after startup before starting keep-alive pings
    keepAliveTimeout = setTimeout(() => {
      // Randomize interval between 9-13 minutes to prevent synchronized pings
      const getRandomInterval = () => {
        const min = 9 * 60 * 1000; // 9 minutes
        const max = 13 * 60 * 1000; // 13 minutes
        return Math.floor(Math.random() * (max - min + 1)) + min;
      };

      const pingHealth = () => {
        const url = process.env.RENDER_EXTERNAL_URL
          ? `${process.env.RENDER_EXTERNAL_URL}/api/health/full`
          : `http://localhost:${PORT}/api/health/full`;

        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 10000);

        fetch(url, { signal: controller.signal })
          .then((res) => {
            if (!res.ok) {
              throw new Error(`HTTP ${res.status}: ${res.statusText}`);
            }
            return res.json();
          })
          .then((data) => {
            console.log(
              `✓ Keep-alive ping successful - ${data.totalPoems ?? '?'} poems in database`
            );

            // Schedule next ping with new random interval
            keepAliveTimeout = setTimeout(() => {
              pingHealth();
            }, getRandomInterval());
          })
          .catch((err) => {
            console.error(`⚠ Keep-alive ping failed (${url}):`, err.message);

            // Retry with new random interval even on failure
            keepAliveTimeout = setTimeout(() => {
              pingHealth();
            }, getRandomInterval());
          })
          .finally(() => {
            clearTimeout(timeoutId);
          });
      };

      const initialInterval = getRandomInterval();
      console.log(
        `🔄 Starting keep-alive self-ping (every 9-13 minutes, initial: ${Math.round(initialInterval / 60000)} min)`
      );

      // Start first ping after random interval
      keepAliveTimeout = setTimeout(() => {
        pingHealth();
      }, initialInterval);
    }, 30 * 1000); // Wait 30 seconds before first ping
  }

  // Graceful shutdown
  process.on('SIGTERM', () => {
    log.info('Server', 'SIGTERM received — shutting down');

    // Clear keep-alive timeout
    if (keepAliveTimeout) {
      clearTimeout(keepAliveTimeout);
      log.info('Server', 'Keep-alive timeout cleared');
    }

    // Close server first, then database pool, then flush Sentry
    server.close(async () => {
      log.info('Server', 'HTTP server closed');
      pool.end(async () => {
        log.info('Server', 'Database pool closed');
        await Sentry.close(2000);
        process.exit(0);
      });
    });
  });
}
