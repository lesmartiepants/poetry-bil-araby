/**
 * Run an offline tashkeel review on localhost.
 * node scripts/serve-tashkeel-review.mjs MANIFEST RESULTS [--port 8766] [--audio AUDIO_MAP]
 * Add --score to evaluate saved votes privately. Use the same audio map as the review session.
 * AUDIO_MAP is optional JSON keyed by review item key, then A/B. Paths are relative to that file.
 * Targeted takes can specify {file, cues, duration} for playback highlights.
 */
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { textHash, validCues } from '../server/word-alignment-cues.js';

const TYPES = { '.m4a': 'audio/mp4', '.mp3': 'audio/mpeg', '.wav': 'audio/wav' };
const HTML = readFileSync(new URL('./tashkeel-review.html', import.meta.url));
const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
const string = (value) => (typeof value === 'string' ? value : '');
const lines = (value) =>
  Array.isArray(value) ? value.filter((line) => typeof line === 'string') : [];

function localAudio(file, root) {
  if (typeof file !== 'string' || !file) return null;
  const path = resolve(root, file);
  const type = TYPES[extname(path).toLowerCase()];
  if (!type) throw new Error(`Unsupported audio extension for ${path}`);
  try {
    const stat = statSync(path);
    return stat.isFile() && stat.size > 0 ? { path, type, size: stat.size } : null;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return null;
  }
}

function recordingCueStarts(config, root, file, text) {
  if (!config.cues || !file) return null;
  const { audioHash, cues } = readJson(resolve(root, config.cues));
  const checksum = createHash('sha256').update(readFileSync(file.path)).digest('hex');
  const { duration } = config;
  if (
    checksum !== audioHash ||
    cues?.textHash !== textHash(text) ||
    !Number.isFinite(duration) ||
    duration <= 0 ||
    !validCues(cues, text, duration + 0.05) ||
    cues.wordStarts.flat().includes(null)
  ) {
    throw new Error(`Playback cues do not match the review take: ${file.path}`);
  }
  return cues.wordStarts;
}

function publicReview(review, audioFiles, audioRoot) {
  if (!Array.isArray(review) || review.length === 0) throw new Error('Review has no items');
  const seen = new Set();
  const audio = new Map();
  const items = review.map((item, index) => {
    const key = string(item.key);
    const targeted = item.group === 'targeted';
    if (!key || seen.has(key) || !['targeted', 'random', 'blind'].includes(item.group)) {
      throw new Error(`Invalid or duplicate review item at index ${index}`);
    }
    seen.add(key);
    const getVariant = (letter) =>
      Array.isArray(item.variants) ? item.variants['AB'.indexOf(letter)] : item.variants?.[letter];
    const takes = ['A', 'B'].map((letter) => {
      const variant = getVariant(letter);
      const text = lines(variant?.lines);
      if (!text.length) throw new Error(`Missing ${letter} text for ${key}`);
      const config = audioFiles[key]?.[letter];
      const file = localAudio(typeof config === 'string' ? config : config?.file, audioRoot);
      return {
        letter,
        label: targeted ? string(variant.label) || letter : letter,
        lines: text,
        file,
        ...(targeted &&
          config?.cues && { wordStarts: recordingCueStarts(config, audioRoot, file, text) }),
      };
    });
    // An audio take on only one side would disclose the answer in a blind comparison.
    const exposeAudio = targeted || takes.every((take) => take.file);
    const variants = takes.map(({ file, ...take }) => {
      if (!file || !exposeAudio) return take;
      const url = `/audio/${index}/${take.letter}`;
      audio.set(url, file);
      return { ...take, audio: url };
    });
    return {
      key,
      group: targeted ? 'targeted' : 'blind',
      label: targeted ? string(item.label) : '',
      title: string(item.poem?.title ?? item.poem?.title_ar ?? item.poem),
      poet: string(item.poem?.poet ?? item.poem?.poet_ar),
      english: lines(item.english_lines),
      variants,
      ...(targeted && {
        source: {
          lines: lines(item.source?.lines ?? item.source_lines ?? item.source),
          notes: item.source?.issues ?? item.source_issues ?? item.source?.notes ?? [],
          rhyme: item.rhyme_lines ?? [],
        },
      }),
    };
  });
  return { items, audio };
}

function send(res, status, value, type = 'text/plain; charset=utf-8') {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' });
  res.end(value);
}

function audioResponse(req, res, { path, type, size }) {
  let start = 0;
  let end = size - 1;
  const range = req.headers.range;
  if (range) {
    const parts = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (!parts || (!parts[1] && !parts[2])) {
      res.writeHead(416, { 'content-range': `bytes */${size}` }).end();
      return;
    }
    if (parts[1]) {
      start = Number(parts[1]);
      if (parts[2]) end = Math.min(end, Number(parts[2]));
    } else {
      start = Math.max(0, size - Number(parts[2]));
    }
    if (start > end) {
      res.writeHead(416, { 'content-range': `bytes */${size}` }).end();
      return;
    }
  }
  res.writeHead(range ? 206 : 200, {
    'content-type': type,
    'content-length': end - start + 1,
    'accept-ranges': 'bytes',
    'cache-control': 'no-store',
    ...(range && { 'content-range': `bytes ${start}-${end}/${size}` }),
  });
  if (req.method === 'HEAD') res.end();
  else
    createReadStream(path, { start, end })
      .on('error', () => res.destroy())
      .pipe(res);
}

async function requestVote(req) {
  const chunks = [];
  let length = 0;
  for await (const chunk of req) {
    length += chunk.length;
    if (length > 4096) throw new Error('Vote too large');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString());
}

function loadReview({ manifestPath, resultsPath, audioPath }) {
  if (
    resolve(manifestPath) === resolve(resultsPath) ||
    (audioPath && resolve(audioPath) === resolve(resultsPath))
  ) {
    throw new Error('Results must use a separate file');
  }
  const { review, answers } = readJson(manifestPath);
  const { items, audio } = publicReview(
    review?.items,
    audioPath ? readJson(audioPath) : {},
    dirname(audioPath || manifestPath)
  );
  const session = createHash('sha256')
    .update(JSON.stringify([items, answers]))
    .digest('hex');
  let votes = {};
  try {
    const previous = readJson(resultsPath);
    if (previous.session !== session) throw new Error('Results belong to a different manifest');
    votes = previous.votes;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  return { items, audio, votes, session, answers };
}

const choicesFor = ({ group }) => (group === 'targeted' ? ['pass', 'worse'] : ['A', 'B', 'equal']);

export function scoreReview(config) {
  const { items, votes, answers } = loadReview(config);
  const targeted = items.filter((item) => item.group === 'targeted');
  const blind = items.filter((item) => item.group === 'blind');
  if (targeted.length !== 12 || blind.length !== 12) {
    throw new Error('The review gate requires 12 targeted and 12 blind items');
  }
  if (
    Object.keys(votes).length !== 24 ||
    !items.every((item) => choicesFor(item).includes(votes[item.key]))
  ) {
    throw new Error('The review gate requires a valid vote for each of the 24 items');
  }
  const targetedPass = targeted.filter((item) => votes[item.key] === 'pass').length;
  const blindPass = blind.filter((item) => {
    const candidate = answers?.by_key?.[item.key]?.candidate_variant;
    if (!['A', 'B'].includes(candidate))
      throw new Error('A blind answer is missing from the manifest');
    return votes[item.key] === 'equal' || votes[item.key] === candidate;
  }).length;
  return {
    targeted: targetedPass,
    blind: blindPass,
    gate_passed: targetedPass === 12 && blindPass >= 11,
  };
}

export function makeReviewServer(config) {
  const { items, audio, session, votes: previousVotes } = loadReview(config);
  let votes = previousVotes;
  const { resultsPath } = config;
  const itemByKey = new Map(items.map((item) => [item.key, item]));

  return createServer(async (req, res) => {
    // This runner is loopback only. Require a matching Origin on browser writes.
    const url = req.url;
    if (req.method === 'GET' && url === '/')
      return send(res, 200, HTML, 'text/html; charset=utf-8');
    if (req.method === 'GET' && url === '/review.json') {
      return send(res, 200, JSON.stringify({ items, votes }), 'application/json');
    }
    if (['GET', 'HEAD'].includes(req.method) && audio.has(url)) {
      return audioResponse(req, res, audio.get(url));
    }
    if (req.method !== 'POST' || url !== '/vote') return send(res, 404, 'Not found');
    if (
      req.headers.origin !== `http://${req.headers.host}` ||
      !req.headers['content-type']?.startsWith('application/json')
    ) {
      return send(res, 403, 'Invalid vote origin');
    }
    let vote;
    try {
      vote = await requestVote(req);
    } catch {
      return send(res, 400, 'Invalid vote');
    }
    const item = itemByKey.get(vote?.key);
    if (!item || !choicesFor(item).includes(vote.choice)) return send(res, 400, 'Invalid vote');
    try {
      const next = { ...votes, [item.key]: vote.choice };
      const temporary = `${resultsPath}.${randomUUID()}.tmp`;
      writeFileSync(temporary, `${JSON.stringify({ session, votes: next }, null, 2)}\n`);
      renameSync(temporary, resultsPath);
      votes = next;
      return send(res, 200, 'Saved');
    } catch (error) {
      console.error(error.message);
      return send(res, 500, 'Vote could not be saved');
    }
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { positionals, values } = parseArgs({
      allowPositionals: true,
      options: {
        port: { type: 'string', default: '8766' },
        audio: { type: 'string' },
        score: { type: 'boolean' },
      },
    });
    if (positionals.length !== 2) {
      throw new Error(
        'Usage: serve-tashkeel-review.mjs MANIFEST RESULTS [--port 8766 | --score] [--audio AUDIO_MAP]'
      );
    }
    const config = {
      manifestPath: positionals[0],
      resultsPath: positionals[1],
      audioPath: values.audio,
    };
    if (values.score) {
      const result = scoreReview(config);
      console.log(
        `Targeted ${result.targeted}/12 · Blind ${result.blind}/12 · ${result.gate_passed ? 'passed' : 'failed'}`
      );
      if (!result.gate_passed) process.exitCode = 1;
    } else {
      const server = makeReviewServer(config);
      server.listen(Number(values.port), '127.0.0.1', () => {
        console.log(`Tashkeel review http://127.0.0.1:${server.address().port}/`);
      });
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
