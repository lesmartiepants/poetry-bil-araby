#!/usr/bin/env node
/**
 * Rank candidates from a pasted pairwise results JSON (the "Copy results" output of the review page).
 *   node voice-optimization/optimizer/rank.mjs results.json [--out rank.json] [--boot 1000] [--seed 1]
 * Bradley-Terry fit by the MM algorithm, ties counted as half a win, "both bad" left out of the fit.
 * Reports strength (log scale, mean 0) with bootstrap 95% intervals and rank intervals, win rate vs `ref`,
 * and chip counts per candidate. Markdown table to stdout, full detail to rank.json.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mulberry } from './lib/pairwise.mjs';

/** comps: [{a, b, score}] where score is a's share of the point (1, 0.5, 0). Returns {id: logStrength}. */
export function fitBT(comps, ids, { iters = 500, prior = 0.5 } = {}) {
  const idx = new Map(ids.map((id, i) => [id, i]));
  const n = ids.length;
  const w = Array(n).fill(0); // wins
  const pairs = new Map(); // "i|j" -> games between i and j
  for (const { a, b, score } of comps) {
    const i = idx.get(a);
    const j = idx.get(b);
    if (i == null || j == null || i === j) continue;
    w[i] += score;
    w[j] += 1 - score;
    const k = i < j ? `${i}|${j}` : `${j}|${i}`;
    pairs.set(k, (pairs.get(k) || 0) + 1);
  }
  // weak prior: a half-win and half-loss against a virtual average opponent keeps all-win/all-loss items finite
  for (let i = 0; i < n; i += 1) w[i] += prior;
  const p = Array(n).fill(1);
  for (let it = 0; it < iters; it += 1) {
    const denom = Array(n).fill(0);
    for (let i = 0; i < n; i += 1) denom[i] += (2 * prior) / (p[i] + 1);
    for (const [k, g] of pairs) {
      const [i, j] = k.split('|').map(Number);
      const d = g / (p[i] + p[j]);
      denom[i] += d;
      denom[j] += d;
    }
    let delta = 0;
    const next = p.map((_, i) => (denom[i] > 0 ? w[i] / denom[i] : p[i]));
    const gm = Math.exp(next.reduce((s, x) => s + Math.log(x), 0) / n);
    for (let i = 0; i < n; i += 1) {
      next[i] /= gm;
      delta = Math.max(delta, Math.abs(Math.log(next[i]) - Math.log(p[i])));
      p[i] = next[i];
    }
    if (delta < 1e-10) break;
  }
  return Object.fromEntries(ids.map((id, i) => [id, Math.log(p[i])]));
}

const pct = (arr, q) => {
  const s = [...arr].sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.max(0, Math.round(q * (s.length - 1))))];
};

export function rank(results, { boot = 1000, seed = 1 } = {}) {
  const all = results.comparisons || [];
  const comps = [];
  let bad = 0;
  for (const c of all) {
    if (c.choice === 'bad') bad += 1;
    else if (c.aCandidate !== c.bCandidate && ['a', 'b', 'same'].includes(c.choice)) {
      comps.push({ a: c.aCandidate, b: c.bCandidate, score: c.choice === 'a' ? 1 : c.choice === 'b' ? 0 : 0.5 });
    }
  }
  const ids = [...new Set(comps.flatMap((c) => [c.a, c.b]))].sort();
  const fit = fitBT(comps, ids);
  const rand = mulberry(`boot-${seed}`);
  const draws = Object.fromEntries(ids.map((id) => [id, []]));
  const ranks = Object.fromEntries(ids.map((id) => [id, []]));
  for (let b = 0; b < boot; b += 1) {
    const sample = comps.map(() => comps[Math.floor(rand() * comps.length)]);
    const f = fitBT(sample, ids, { iters: 200 });
    const order = [...ids].sort((x, y) => f[y] - f[x]);
    order.forEach((id, r) => ranks[id].push(r + 1));
    for (const id of ids) draws[id].push(f[id]);
  }
  const vsRef = {};
  const chips = {};
  const wins = {};
  const games = {};
  for (const id of ids) {
    vsRef[id] = { games: 0, points: 0 };
    chips[id] = {};
    wins[id] = 0;
    games[id] = 0;
  }
  for (const c of comps) {
    for (const [me, other, pts] of [[c.a, c.b, c.score], [c.b, c.a, 1 - c.score]]) {
      wins[me] += pts;
      games[me] += 1;
      if (other === 'ref') {
        vsRef[me].games += 1;
        vsRef[me].points += pts;
      }
    }
  }
  for (const c of all) {
    for (const [side, cand] of [['a', c.aCandidate], ['b', c.bCandidate]]) {
      if (!chips[cand]) chips[cand] = {};
      for (const ch of c.chips?.[side] || []) chips[cand][ch] = (chips[cand][ch] || 0) + 1;
    }
  }
  const table = [...ids]
    .sort((x, y) => fit[y] - fit[x])
    .map((id, i) => ({
      rank: i + 1,
      candidate: id,
      strength: +fit[id].toFixed(3),
      ci95: [+pct(draws[id], 0.025).toFixed(3), +pct(draws[id], 0.975).toFixed(3)],
      rankCi95: [pct(ranks[id], 0.025), pct(ranks[id], 0.975)],
      games: games[id],
      winRate: games[id] ? +(wins[id] / games[id]).toFixed(3) : null,
      winRateVsRef: id === 'ref' ? null : vsRef[id].games ? +(vsRef[id].points / vsRef[id].games).toFixed(3) : null,
      gamesVsRef: id === 'ref' ? null : vsRef[id].games,
      chips: chips[id] || {},
    }));
  return { round: results.round, track: results.track, comparisons: all.length, used: comps.length, bothBad: bad, bootstrap: boot, ranking: table };
}

export function toMarkdown(r) {
  const out = [`Round ${r.round} track ${r.track}: ${r.used} usable of ${r.comparisons} comparisons (${r.bothBad} both bad), ${r.bootstrap} bootstrap draws`, ''];
  out.push('| Rank | Candidate | Strength (95% CI) | Rank range | Win rate | Win rate vs ref (n) |', '|---|---|---|---|---|---|');
  for (const t of r.ranking) {
    const vs = t.winRateVsRef == null ? '-' : `${t.winRateVsRef} (${t.gamesVsRef})`;
    out.push(`| ${t.rank} | ${t.candidate} | ${t.strength} (${t.ci95[0]} to ${t.ci95[1]}) | ${t.rankCi95[0]}-${t.rankCi95[1]} | ${t.winRate} | ${vs} |`);
  }
  const names = [...new Set(r.ranking.flatMap((t) => Object.keys(t.chips)))].sort();
  if (names.length) {
    out.push('', '| Candidate | ' + names.join(' | ') + ' |', '|---|' + names.map(() => '---').join('|') + '|');
    for (const t of r.ranking) out.push(`| ${t.candidate} | ` + names.map((n) => t.chips[n] || 0).join(' | ') + ' |');
  }
  return out.join('\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  const opt = (n, d) => {
    const i = argv.indexOf(`--${n}`);
    return i >= 0 ? argv[i + 1] : d;
  };
  const file = argv.find((a, i) => !a.startsWith('--') && !(i > 0 && argv[i - 1].startsWith('--')));
  if (!file) {
    console.error('usage: rank.mjs results.json [--out rank.json] [--boot 1000] [--seed 1]');
    process.exit(2);
  }
  const res = rank(JSON.parse(fs.readFileSync(file, 'utf8')), { boot: Number(opt('boot', 1000)), seed: Number(opt('seed', 1)) });
  const out = opt('out', path.join(path.dirname(path.resolve(file)), 'rank.json'));
  fs.writeFileSync(out, JSON.stringify(res, null, 2));
  console.log(toMarkdown(res));
  console.error(`wrote ${out}`);
}
