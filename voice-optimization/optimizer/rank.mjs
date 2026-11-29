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

// ------------------------------------------------------------------ round 2: voice x mood x temperature
const HYP = path.join(path.dirname(fileURLToPath(import.meta.url)), 'voice-mood-hypothesis.json');

/** Bradley-Terry strengths for `labelOf`-labelled sides, with bootstrap draws. comps: round-2 comparisons. */
function btByLabel(comps, labelOf, { boot, seed }) {
  const rows = [];
  for (const c of comps) {
    if (!['a', 'b', 'same'].includes(c.choice)) continue;
    const a = labelOf(c, 'a');
    const b = labelOf(c, 'b');
    if (a == null || b == null || a === b) continue;
    rows.push({ a, b, score: c.choice === 'a' ? 1 : c.choice === 'b' ? 0 : 0.5 });
  }
  const ids = [...new Set(rows.flatMap((r) => [r.a, r.b]))].sort();
  if (!ids.length) return { ids, fit: {}, draws: {}, n: 0 };
  const fit = fitBT(rows, ids);
  const rand = mulberry(`r2-${seed}-${ids.join(',')}`);
  const draws = Object.fromEntries(ids.map((id) => [id, []]));
  for (let b = 0; b < boot; b += 1) {
    const sample = rows.map(() => rows[Math.floor(rand() * rows.length)]);
    const f = fitBT(sample, ids, { iters: 150 });
    for (const id of ids) draws[id].push(f[id]);
  }
  return { ids, fit, draws, n: rows.length };
}
const ci = (arr) => [+pct(arr, 0.025).toFixed(3), +pct(arr, 0.975).toFixed(3)];
const table = (bt) => Object.fromEntries(bt.ids.map((id) => [id, { strength: +bt.fit[id].toFixed(3), ci95: ci(bt.draws[id]) }]));

function shipRates(ship, takes, keyOf, { boot, seed }) {
  const groups = {};
  for (const [id, v] of Object.entries(ship || {})) {
    const k = keyOf(takes[id]);
    if (k == null) continue;
    (groups[k] ||= []).push(v ? 1 : 0);
  }
  const rand = mulberry(`ship-${seed}`);
  return Object.fromEntries(
    Object.entries(groups)
      .sort()
      .map(([k, arr]) => {
        const ds = [];
        for (let b = 0; b < boot; b += 1) {
          let t = 0;
          for (let i = 0; i < arr.length; i += 1) t += arr[Math.floor(rand() * arr.length)];
          ds.push(t / arr.length);
        }
        const yes = arr.reduce((x, y) => x + y, 0);
        return [k, { n: arr.length, yes, rate: +(yes / arr.length).toFixed(3), ci95: ci(ds) }];
      })
  );
}

/**
 * Round 2 analysis. results.comparisons carry aVoice/bVoice/aTemp/bTemp/moodGroup; results.ship = {takeId: bool};
 * results.takes = {takeId: {voice, temp, moodGroup}}. Strengths are log-scale Bradley-Terry. Voice x mood group is fit
 * separately inside each mood group (pairs never cross poems), so strengths are relative to that group's mean voice.
 */
export function rankRound2(results, { boot = 500, seed = 1, hypothesis } = {}) {
  hypothesis ||= JSON.parse(fs.readFileSync(HYP, 'utf8'));
  const comps = (results.comparisons || []).filter((c) => c.aVoice != null);
  const takes = results.takes || {};
  const ship = results.ship || {};
  const groups = [...new Set(comps.map((c) => c.moodGroup).filter(Boolean))].sort();
  const opt = { boot, seed };
  const byVoice = btByLabel(comps, (c, s) => c[`${s}Voice`], opt);
  const byTemp = btByLabel(comps, (c, s) => c[`${s}Temp`], opt);
  const byTempVoice = {};
  for (const v of [...new Set(comps.flatMap((c) => [c.aVoice, c.bVoice]))].sort()) {
    // the temperature effect inside one voice: only same-voice comparisons carry it
    byTempVoice[v] = table(btByLabel(comps.filter((c) => c.aVoice === v && c.bVoice === v), (c, s) => c[`${s}Temp`], opt));
  }
  const cells = table(btByLabel(comps, (c, s) => `${c[`${s}Voice`]}|${c[`${s}Temp`]}`, opt));
  const byVoiceGroup = {};
  const groupFits = {};
  for (const g of groups) {
    const bt = btByLabel(comps.filter((c) => c.moodGroup === g), (c, s) => c[`${s}Voice`], opt);
    groupFits[g] = bt;
    byVoiceGroup[g] = table(bt);
  }
  const ships = {
    byVoice: shipRates(ship, takes, (t) => t?.voice, opt),
    byTemp: shipRates(ship, takes, (t) => t?.temp, opt),
    byVoiceGroup: shipRates(ship, takes, (t) => (t ? `${t.voice}|${t.moodGroup}` : null), opt),
    byTempVoice: shipRates(ship, takes, (t) => (t ? `${t.voice}|${t.temp}` : null), opt),
    overall: shipRates(ship, takes, () => 'all', opt).all,
  };
  // hypothesis: per voice, within-group strength difference (grave minus bold) with a bootstrap CI
  const diff = (v, g1, g2) => {
    const a = groupFits[g1]?.draws[v];
    const b = groupFits[g2]?.draws[v];
    if (!a || !b) return null;
    return { diff: +(groupFits[g1].fit[v] - groupFits[g2].fit[v]).toFixed(3), ci95: ci(a.map((x, i) => x - b[i])) };
  };
  const verdicts = {};
  for (const [v, prediction] of Object.entries(hypothesis.predictionsForRound2 || {})) {
    const d = diff(v, 'grave', 'bold');
    const sg = byVoiceGroup.grave?.[v];
    const sb = byVoiceGroup.bold?.[v];
    let verdict = 'inconclusive';
    let basis = 'no comparisons for this voice in both mood groups';
    if (d && (v === 'Orus' || v === 'Enceladus')) {
      const sign = v === 'Orus' ? 1 : -1; // Orus: grave above bold; Enceladus: bold above grave
      const [lo, hi] = d.ci95;
      if (sign > 0 ? lo > 0 : hi < 0) verdict = 'confirmed';
      else if (sign > 0 ? hi < 0 : lo > 0) verdict = 'contradicted';
      basis = `grave minus bold strength ${d.diff} (95% CI ${lo} to ${hi}); predicted ${sign > 0 ? 'positive' : 'negative'}`;
    } else if (d) {
      // "good on both": above the group mean in both groups, judged by the CI
      if (sg && sb) {
        if (sg.ci95[0] > 0 && sb.ci95[0] > 0) verdict = 'confirmed';
        else if (sg.ci95[1] < 0 || sb.ci95[1] < 0) verdict = 'contradicted';
      }
      basis = `strength vs group mean: grave ${sg ? `${sg.strength} (${sg.ci95.join(' to ')})` : 'n/a'}, bold ${sb ? `${sb.strength} (${sb.ci95.join(' to ')})` : 'n/a'}; grave minus bold ${d.diff} (${d.ci95.join(' to ')})`;
    }
    verdicts[v] = { prediction, verdict, basis };
  }
  return {
    round: results.round,
    track: results.track,
    comparisons: results.comparisons?.length || 0,
    used: byVoice.n,
    bootstrap: boot,
    strength: { byVoice: table(byVoice), byTemperature: table(byTemp), byVoiceByMoodGroup: byVoiceGroup, temperatureWithinVoice: byTempVoice, voiceTemperatureCells: cells },
    shipRate: ships,
    hypothesis: verdicts,
  };
}

export function round2Markdown(r) {
  const out = [`Round ${r.round} track ${r.track}: ${r.used} usable of ${r.comparisons} comparisons, ${r.bootstrap} bootstrap draws. Strength = Bradley-Terry log scale (mean 0 within each fit), 95% CI in brackets.`, ''];
  const sect = (title, obj, ships) => {
    out.push(`### ${title}`, '', '| Level | Strength [95% CI] | Ship rate (n) [95% CI] |', '|---|---|---|');
    for (const [k, v] of Object.entries(obj)) {
      const sh = ships?.[k];
      out.push(`| ${k} | ${v.strength} [${v.ci95[0]}, ${v.ci95[1]}] | ${sh ? `${sh.rate} (${sh.n}) [${sh.ci95[0]}, ${sh.ci95[1]}]` : '-'} |`);
    }
    out.push('');
  };
  const sub = (obj, suffixOrPrefix, side) =>
    Object.fromEntries(Object.entries(obj).filter(([k]) => (side === 'end' ? k.endsWith(`|${suffixOrPrefix}`) : k.startsWith(`${suffixOrPrefix}|`))).map(([k, v]) => [k.split('|')[side === 'end' ? 0 : 1], v]));
  sect('By voice', r.strength.byVoice, r.shipRate.byVoice);
  sect('By temperature', r.strength.byTemperature, r.shipRate.byTemp);
  for (const [g, t] of Object.entries(r.strength.byVoiceByMoodGroup)) sect(`Voice within ${g} poems`, t, sub(r.shipRate.byVoiceGroup, g, 'end'));
  sect('Voice x temperature cells (pooled)', r.strength.voiceTemperatureCells, r.shipRate.byTempVoice);
  for (const [v, t] of Object.entries(r.strength.temperatureWithinVoice)) {
    if (Object.keys(t).length) sect(`Temperature within ${v} (same-voice pairs only)`, t, sub(r.shipRate.byTempVoice, v, 'start'));
  }
  out.push('### Against the starting hypothesis (voice-mood-hypothesis.json)', '', '| Voice | Prediction | Verdict | Basis |', '|---|---|---|---|');
  for (const [v, h] of Object.entries(r.hypothesis)) out.push(`| ${v} | ${h.prediction} | ${h.verdict} | ${h.basis} |`);
  if (r.shipRate.overall) out.push('', `Overall ship rate: ${r.shipRate.overall.rate} (${r.shipRate.overall.yes}/${r.shipRate.overall.n})`);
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
  const input = JSON.parse(fs.readFileSync(file, 'utf8'));
  const r2 = !!input.takes; // round 2 results carry the voice/temperature key
  const res = r2 ? rankRound2(input, { boot: Number(opt('boot', 500)), seed: Number(opt('seed', 1)) }) : rank(input, { boot: Number(opt('boot', 1000)), seed: Number(opt('seed', 1)) });
  const out = opt('out', path.join(path.dirname(path.resolve(file)), 'rank.json'));
  fs.writeFileSync(out, JSON.stringify(res, null, 2));
  console.log(r2 ? round2Markdown(res) : toMarkdown(res));
  console.error(`wrote ${out}`);
}
