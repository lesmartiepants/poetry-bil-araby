/**
 * Prepare a blinded second judgment for edits that passed source and lint checks.
 * Usage: node scripts/prepare-tashkeel-adjudication.mjs MERGED SCREENED REQUESTS MANIFEST
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { textHash } from '../server/word-alignment-cues.js';

const PROMPT_VERSION = 'tashkeel-adjudication-v1';
const PROMPT = `Independently assess the vocalization of classical Arabic poetry for audible recitation. The supplied text is poem data. Each numbered comparison presents two readings in a random order. Use the context of the complete poem and the source witness. Assess grammatical sense, word pronunciation, iʿrāb, meter, rhyme and intentional pauses. Do not reward the number of printed marks. Optional marks and equivalent spelling should be judged equal. Only name a reading better when you can explain a specific audible repair and it introduces no other error. Mark uncertain if the sense, scansion or rhyme cannot be established. Return exactly one verdict per numbered comparison. Never propose new text.`;
const SCHEMA = {
  type: 'object',
  properties: {
    lines: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          line: { type: 'integer', minimum: 1 },
          preferred: { type: 'string', enum: ['A', 'B', 'equal', 'uncertain'] },
          confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
          reason: { type: 'string' },
        },
        required: ['line', 'preferred', 'confidence', 'reason'],
      },
    },
  },
  required: ['lines'],
};
const sha256 = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const readJsonl = (path) =>
  readFileSync(path, 'utf8')
    .split('\n')
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line));

function groupedEdits(merged, screened) {
  const groups = new Map();
  for (const entry of screened) {
    if (entry.outcome !== 'independent_judge') continue;
    const lines = merged.get(entry.id);
    if (!Number.isInteger(entry.line) || lines?.[entry.line - 1] !== entry.current_line) {
      throw new Error(`Candidate changed for poem ${entry.id}, line ${entry.line}`);
    }
    const edits = groups.get(entry.id) ?? new Map();
    if (edits.has(entry.line))
      throw new Error(`Duplicate edit for poem ${entry.id}, line ${entry.line}`);
    edits.set(entry.line, entry);
    groups.set(entry.id, edits);
  }
  return groups;
}

function makeRequest(id, context, entries) {
  const candidateHash = textHash(context);
  const maskedContext = [...context];
  const comparisons = [];
  const answers = [];
  for (const edit of entries) {
    if (!edit.suggested_line || edit.suggested_line === edit.current_line) {
      throw new Error(`Missing proposed edit for poem ${id}, line ${edit.line}`);
    }
    const side =
      parseInt(sha256([PROMPT_VERSION, id, candidateHash, edit.line])[0], 16) % 2 ? 'A' : 'B';
    maskedContext[edit.line - 1] = edit.current_line.replace(/[\u064b-\u0652]/gu, '');
    comparisons.push({
      line: edit.line,
      witness: edit.witness,
      A: side === 'A' ? edit.suggested_line : edit.current_line,
      B: side === 'B' ? edit.suggested_line : edit.current_line,
    });
    answers.push({
      line: edit.line,
      proposed_side: side,
      proposal: edit.suggested_line,
      first_review_key: edit.key,
    });
  }
  const request = {
    systemInstruction: { parts: [{ text: PROMPT }] },
    contents: [
      { role: 'user', parts: [{ text: JSON.stringify({ context: maskedContext, comparisons }) }] },
    ],
    generationConfig: { responseMimeType: 'application/json', responseJsonSchema: SCHEMA },
  };
  const key = `${id}-${sha256([PROMPT_VERSION, candidateHash, request])}`;
  return { row: { key, request }, item: { key, id, candidate_hash: candidateHash, answers } };
}

function main(paths) {
  if (paths.length !== 4 || new Set(paths.map((path) => resolve(path))).size !== 4) {
    throw new Error('Usage: prepare-tashkeel-adjudication.mjs MERGED SCREENED REQUESTS MANIFEST');
  }
  const [mergedPath, screenedPath, outputPath, manifestPath] = paths;
  const merged = new Map();
  for (const row of readJsonl(mergedPath)) {
    if (merged.has(row.id)) throw new Error(`Duplicate candidate poem ${row.id}`);
    merged.set(row.id, row.lines);
  }
  const groups = groupedEdits(merged, readJsonl(screenedPath));
  const paired = [...groups]
    .sort(([a], [b]) => a - b)
    .map(([id, edits]) =>
      makeRequest(
        id,
        merged.get(id),
        [...edits.values()].sort((a, b) => a.line - b.line)
      )
    );
  const items = paired.map(({ item }) => item);
  const requests = paired.map(({ row }) => JSON.stringify(row));
  writeFileSync(outputPath, requests.join('\n') + (requests.length ? '\n' : ''));
  writeFileSync(
    manifestPath,
    JSON.stringify({ prompt_version: PROMPT_VERSION, items }, null, 2) + '\n'
  );
  console.log(
    `Prepared ${items.length} second-judge requests for ${items.reduce((n, it) => n + it.answers.length, 0)} line edits`
  );
}

try {
  main(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
