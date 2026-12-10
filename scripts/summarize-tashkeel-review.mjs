/**
 * Validate Gemini Batch review coverage and create an adjudication queue.
 * Usage: node scripts/summarize-tashkeel-review.mjs MANIFEST MERGED RESPONSES REPORT
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { textHash } from '../server/word-alignment-cues.js';

const verdicts = new Set(['clean', 'issue', 'uncertain', 'not_applicable']);
const skeleton = (line) => line.replace(/[\u064b-\u0652]/gu, '');
const optionalText = (value) => value === null || typeof value === 'string';

function readJsonl(path, field) {
  const rows = new Map();
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const row = JSON.parse(line);
    const key = row[field];
    if (key == null || rows.has(key)) throw new Error(`Missing or duplicate ${field} in ${path}`);
    rows.set(key, row);
  }
  return rows;
}

function parseVerdict(response, lineCount) {
  const candidate = response?.candidates?.[0];
  if (candidate?.finishReason !== 'STOP') return null;
  const text = candidate.content?.parts
    ?.filter((part) => !part.thought)
    .map((part) => part.text ?? '')
    .join('');
  try {
    const judgment = JSON.parse(text);
    if (
      !optionalText(judgment.bahr) ||
      !optionalText(judgment.qafiya) ||
      !Array.isArray(judgment.lines) ||
      judgment.lines.length !== lineCount ||
      !judgment.lines.every(
        (line, index) =>
          line?.line === index + 1 &&
          ['irab', 'meter', 'rhyme'].every((field) => verdicts.has(line[field])) &&
          line.irab !== 'not_applicable' &&
          typeof line.reason === 'string' &&
          optionalText(line.suggested_line) &&
          optionalText(line.source_issue)
      )
    ) {
      return null;
    }
    return judgment;
  } catch {
    return null;
  }
}

function summarize(items, merged, responses) {
  const pending = [];
  const adjudication = [];
  const groups = {};
  let clean = 0;
  let optionalSuggestions = 0;
  const expected = new Set();
  for (const item of items) {
    if (expected.has(item.key)) throw new Error(`Duplicate manifest request: ${item.key}`);
    expected.add(item.key);
    const group = (groups[item.group ?? 'unclassified'] ??= { expected: 0, clean: 0, pending: 0 });
    group.expected += 1;
    const lines = merged.get(item.id)?.lines;
    if (
      !Array.isArray(lines) ||
      lines.length !== item.line_count ||
      textHash(lines) !== item.text_hash
    ) {
      throw new Error(`Candidate changed after submission for poem ${item.id}`);
    }
    const entry = responses.get(item.key);
    const judgment = entry?.error ? null : parseVerdict(entry?.response, item.line_count);
    if (!judgment) {
      group.pending += 1;
      pending.push({
        id: item.id,
        key: item.key,
        reason: entry ? 'invalid_response' : 'missing_response',
      });
      continue;
    }
    const review = [];
    for (const [index, line] of judgment.lines.entries()) {
      const before = lines[index];
      const suggestion = line.suggested_line;
      const needsReview =
        ['irab', 'meter', 'rhyme'].some((field) => ['issue', 'uncertain'].includes(line[field])) ||
        line.source_issue !== null;
      if (!needsReview) {
        if (suggestion !== null && suggestion !== before) optionalSuggestions += 1;
        continue;
      }
      review.push({
        ...line,
        current_line: before,
        action:
          line.source_issue !== null ||
          !suggestion ||
          suggestion === before ||
          skeleton(suggestion) !== skeleton(before)
            ? 'editorial_review'
            : 'independent_judge_then_source_and_lint_checks',
      });
    }
    if (review.length) {
      adjudication.push({
        id: item.id,
        key: item.key,
        bahr: judgment.bahr,
        qafiya: judgment.qafiya,
        lines: review,
      });
    } else {
      clean += 1;
      group.clean += 1;
    }
  }
  for (const key of responses.keys()) {
    if (!expected.has(key)) throw new Error(`Response key missing from manifest: ${key}`);
  }
  return { expected: items.length, clean, groups, optionalSuggestions, pending, adjudication };
}

function main() {
  const paths = process.argv.slice(2);
  if (paths.length !== 4 || new Set(paths.map((path) => resolve(path))).size !== 4) {
    throw new Error('Usage: summarize-tashkeel-review.mjs MANIFEST MERGED RESPONSES REPORT');
  }
  const [manifestPath, mergedPath, responsesPath, reportPath] = paths;
  const { items, prompt_version } = JSON.parse(readFileSync(manifestPath, 'utf8'));
  if (!Array.isArray(items) || items.length === 0) throw new Error('Review manifest is empty');
  const report = summarize(items, readJsonl(mergedPath, 'id'), readJsonl(responsesPath, 'key'));
  const clean_fraction = report.clean / report.expected;
  const gate_passed = report.pending.length === 0 && clean_fraction >= 0.95;
  writeFileSync(
    reportPath,
    JSON.stringify({ prompt_version, clean_fraction, gate_passed, ...report }, null, 2) + '\n'
  );
  console.log(
    `${report.clean}/${report.expected} clean, ${report.pending.length} missing or invalid, ${report.adjudication.length} to adjudicate`
  );
  if (!gate_passed) process.exitCode = 1;
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
