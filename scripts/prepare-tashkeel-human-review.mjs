/**
 * Prepare the 24-poem human review from the Phase 1 artifacts, without network access.
 * Usage: node scripts/prepare-tashkeel-human-review.mjs SNAPSHOT MERGED REPORT OUTPUT [--seed SEED]
 * Serve only the `review` object to the browser. Keep `answers` on the review server.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';

const REPORTED_POEM = 5499;
const DEFAULT_SEED = 'tashkeel-human-2026-12-09';
const SAMPLE_PER_GROUP = 6;
const SOURCE_ISSUES = new Set(['suspected_stray_letter', 'check_connected_hemistich']);

function digest(seed, purpose, id) {
  return createHash('sha256')
    .update(JSON.stringify([seed, purpose, id]))
    .digest('hex');
}

function seededOrder(poems, seed, purpose) {
  return poems
    .map((poem) => ({ poem, rank: digest(seed, purpose, poem.id) }))
    .sort((a, b) => a.rank.localeCompare(b.rank, 'en') || a.poem.id - b.poem.id)
    .map(({ poem }) => poem);
}

function readRows(path) {
  const rows = new Map();
  for (const [index, line] of readFileSync(path, 'utf8').split('\n').entries()) {
    if (!line.trim()) continue;
    let row;
    try {
      row = JSON.parse(line);
    } catch {
      throw new Error(`${path} line ${index + 1} is invalid JSON`);
    }
    if (!Number.isSafeInteger(row?.id) || rows.has(row.id)) {
      throw new Error(`${path} line ${index + 1} has a missing or duplicate poem ID`);
    }
    rows.set(row.id, row);
  }
  return rows;
}

// Match the reader's splitLines without importing server dependencies.
function splitLines(text) {
  return (text ?? '')
    .split(/\s*\*\s*|\n+/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function sameLines(a, b) {
  return Array.isArray(b) && a.length === b.length && a.every((line, index) => line === b[index]);
}

function finalMarks(line) {
  const letters = line.match(/(?=\p{Script=Arabic})\p{Letter}\p{Mark}*/gu) ?? [];
  return letters.at(-1)?.slice(1) ?? '';
}

function changedRhymeLines(poem) {
  if (!poem.rhymeHits) return [];
  const halfLines = poem.snapshot.content.includes('*') && poem.source.length % 2 === 0;
  const lines = [];
  for (const [index, candidate] of poem.candidate.entries()) {
    if (halfLines && index % 2 === 0) continue;
    const oldVowel = finalMarks(poem.current[index]).match(/[\u064E-\u0650]/u)?.[0];
    const newVowel = finalMarks(candidate).match(/[\u064E-\u0650]/u)?.[0];
    if (!finalMarks(poem.source[index]) && newVowel && newVowel !== oldVowel) {
      lines.push(index + 1);
    }
  }
  return lines;
}

function collectPoems(snapshots, merged, report) {
  const diffs = new Map(report.diffs.map((diff) => [diff.id, diff]));
  if (diffs.size !== report.diffs.length || report.changed !== diffs.size) {
    throw new Error('The merge report has an inconsistent list of changed poems');
  }
  const sourceIssues = new Map();
  for (const { id, line, issue, token } of report.exceptions) {
    if (!SOURCE_ISSUES.has(issue)) continue;
    if (!sourceIssues.has(id)) sourceIssues.set(id, []);
    sourceIssues.get(id).push({ line, issue, token });
  }

  const poems = new Map();
  for (const [id, row] of merged) {
    const snapshot = snapshots.get(id);
    if (typeof snapshot?.content !== 'string')
      throw new Error(`Missing source text for poem ${id}`);
    const source = splitLines(snapshot.content);
    const current = splitLines(snapshot.diacritized_content ?? snapshot.content);
    const candidate = row.lines;
    if (
      !Array.isArray(candidate) ||
      !candidate.length ||
      candidate.length !== source.length ||
      candidate.length !== current.length ||
      candidate.some((line) => typeof line !== 'string' || !line.trim())
    ) {
      throw new Error(`Candidate lines do not match the source layout for poem ${id}`);
    }
    const changed = !sameLines(candidate, current);
    const diff = diffs.get(id);
    if (
      changed !== Boolean(diff) ||
      (diff &&
        (!sameLines(current, diff.before) ||
          !sameLines(candidate, diff.after) ||
          diff.changed_chars !== row.changed_chars))
    ) {
      throw new Error(`Snapshot, merge and report disagree for poem ${id}`);
    }
    poems.set(id, {
      id,
      snapshot,
      source,
      current,
      candidate,
      changed,
      changedChars: row.changed_chars,
      rhymeHits: row.rule_hits?.rhyme_vowel ?? 0,
      sourceIssues: sourceIssues.get(id) ?? [],
    });
  }
  if (
    report.rows !== snapshots.size ||
    report.eligible !== merged.size ||
    [...diffs.keys()].some((id) => !poems.has(id))
  ) {
    throw new Error('Snapshot, merge and report disagree on the review population');
  }
  return poems;
}

function selectReview(poems, seed) {
  const reported = poems.get(REPORTED_POEM);
  if (!reported?.changed)
    throw new Error(`Reported poem ${REPORTED_POEM} needs a changed candidate`);
  const targeted = [{ poem: reported, label: `Reported recitation (${REPORTED_POEM})` }];
  const selected = new Set([REPORTED_POEM]);
  const all = [...poems.values()];
  const changed = all
    .filter((poem) => poem.changed)
    .sort((a, b) => b.changedChars - a.changedChars || a.id - b.id);

  const addTargeted = (pool, count, label) => {
    const items = pool.filter((poem) => !selected.has(poem.id)).slice(0, count);
    if (items.length !== count) throw new Error(`${label} needs ${count} distinct eligible poems`);
    for (const poem of items) {
      selected.add(poem.id);
      targeted.push({ poem, label });
    }
  };

  addTargeted(changed, 6, 'Largest text changes');
  const rhyme = changed
    .filter((poem) => changedRhymeLines(poem).length)
    .sort((a, b) => b.rhymeHits - a.rhymeHits || b.changedChars - a.changedChars || a.id - b.id);
  addTargeted(rhyme, 3, 'Rhyme ending changes');
  const anomalies = all
    .filter((poem) => poem.sourceIssues.length)
    .sort((a, b) => Number(b.changed) - Number(a.changed) || a.id - b.id);
  addTargeted(anomalies, 2, 'Possible source-text defects');

  const remaining = all.filter((poem) => !selected.has(poem.id));
  const sample = (isChanged) => {
    const pool = remaining.filter((poem) => poem.changed === isChanged);
    if (pool.length < SAMPLE_PER_GROUP)
      throw new Error('Blind review needs six poems from each group');
    return seededOrder(pool, seed, 'random-sample').slice(0, SAMPLE_PER_GROUP);
  };
  const random = seededOrder([...sample(true), ...sample(false)], seed, 'random-order');
  return { targeted, random };
}

function reviewItem(poem, group, label, seed) {
  const key = digest(seed, 'review-item', poem.id).slice(0, 24);
  const candidateFirst = Number.parseInt(digest(seed, 'variant-side', poem.id)[0], 16) % 2 === 0;
  const candidateVariant = candidateFirst ? 'A' : 'B';
  const targeted = group === 'targeted';
  const variants = {};
  for (const side of ['A', 'B']) {
    const candidate = side === candidateVariant;
    variants[side] = {
      label: targeted ? (candidate ? 'Candidate' : 'Current') : `Version ${side}`,
      lines: candidate ? poem.candidate : poem.current,
    };
  }

  const { title, title_en, poet, poet_en, era, cached_translation } = poem.snapshot;
  return {
    item: {
      key,
      group,
      label,
      poem: { ...(targeted ? { id: poem.id } : {}), title, title_en, poet, poet_en, era },
      english_lines: splitLines(cached_translation),
      variants,
      ...(targeted
        ? {
            source_lines: poem.source,
            source_issues: poem.sourceIssues,
            rhyme_lines: changedRhymeLines(poem),
          }
        : {}),
    },
    answer: { poem_id: poem.id, changed: poem.changed, candidate_variant: candidateVariant },
  };
}

function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { seed: { type: 'string', default: DEFAULT_SEED } },
  });
  if (positionals.length !== 4 || !values.seed.trim()) {
    throw new Error(
      'Usage: prepare-tashkeel-human-review.mjs SNAPSHOT MERGED REPORT OUTPUT [--seed SEED]'
    );
  }
  if (new Set(positionals.map((path) => resolve(path))).size !== positionals.length) {
    throw new Error('Input and output paths must be distinct');
  }

  const [snapshotPath, mergedPath, reportPath, outputPath] = positionals;
  const report = JSON.parse(readFileSync(reportPath, 'utf8'));
  const poems = collectPoems(readRows(snapshotPath), readRows(mergedPath), report);
  const { seed } = values;
  const { targeted, random } = selectReview(poems, seed);
  const records = [
    ...targeted.map(({ poem, label }) => reviewItem(poem, 'targeted', label, seed)),
    ...random.map((poem, index) => reviewItem(poem, 'random', `Blind review ${index + 1}`, seed)),
  ];
  const manifest = {
    review: { schema_version: 1, items: records.map(({ item }) => item) },
    answers: {
      seed,
      by_key: Object.fromEntries(records.map(({ item, answer }) => [item.key, answer])),
    },
  };
  writeFileSync(outputPath, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`Prepared ${targeted.length} targeted and ${random.length} blind review items`);
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
