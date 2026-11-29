#!/usr/bin/env node
/**
 * Round 3 ship report from the ship-mode review results.
 *   node voice-optimization/optimizer/ship-report.mjs results.json [--out ship-report.json] [--boot 2000]
 * results = {round:3, mode:'ship', ship:{takeId:bool}, best:{poemId:takeId}, chips, notes, takes:{takeId:{arm,voice,temp,model,via,poemId,take}}}
 * Arms: enc (Enceladus, unset temperature), sul (Sulafat), aut (Autonoe), enc01 (Enceladus, temperature 0.1),
 * batch (Enceladus via batchGenerateContent), lite (Flash-Lite, Enceladus).
 * Rates carry Wilson 95% intervals. Differences are paired by poem and carry a bootstrap-over-poems 95% interval.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mulberry } from './lib/pairwise.mjs';

export function wilson(yes, n, z = 1.96) {
  if (!n) return null;
  const p = yes / n;
  const d = 1 + (z * z) / n;
  const c = (p + (z * z) / (2 * n)) / d;
  const h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return [+Math.max(0, c - h).toFixed(3), +Math.min(1, c + h).toFixed(3)];
}
const rate = (arr) => ({ n: arr.length, yes: arr.filter(Boolean).length, rate: arr.length ? +(arr.filter(Boolean).length / arr.length).toFixed(3) : null, ci95: wilson(arr.filter(Boolean).length, arr.length) });
const pct = (arr, q) => {
  const s = [...arr].sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.max(0, Math.round(q * (s.length - 1))))];
};

export function shipReport(results, { boot = 2000, seed = 1 } = {}) {
  const takes = results.takes || {};
  const ship = results.ship || {};
  const rows = Object.entries(takes)
    .filter(([id]) => ship[id] != null)
    .map(([id, t]) => ({ id, ...t, yes: !!ship[id] }));
  const unanswered = Object.keys(takes).length - rows.length;
  const arms = [...new Set(rows.map((r) => r.arm))].sort();
  const byArm = Object.fromEntries(arms.map((a) => [a, rate(rows.filter((r) => r.arm === a).map((r) => r.yes))]));
  // per-poem ship value of an arm = mean of that arm's answers on that poem (arms with 2 takes average)
  const perPoem = (arm) => {
    const m = new Map();
    for (const r of rows.filter((x) => x.arm === arm)) (m.get(r.poemId) || m.set(r.poemId, []).get(r.poemId)).push(r.yes ? 1 : 0);
    return new Map([...m].map(([p, a]) => [p, a.reduce((x, y) => x + y, 0) / a.length]));
  };
  const rand = mulberry(`ship-${seed}`);
  /** paired difference (a minus b) over the poems both arms covered; bootstrap over poems */
  const paired = (armsA, armsB) => {
    const mean = (arms2, p) => {
      const v = arms2.map((a) => perPoem(a).get(p)).filter((x) => x != null);
      return v.length ? v.reduce((x, y) => x + y, 0) / v.length : null;
    };
    const ps = [...new Set(rows.map((r) => r.poemId))].filter((p) => mean(armsA, p) != null && mean(armsB, p) != null);
    if (!ps.length) return { poems: 0, diff: null, ci95: null };
    const d = (sample) => sample.reduce((s, p) => s + mean(armsA, p) - mean(armsB, p), 0) / sample.length;
    const ds = [];
    for (let b = 0; b < boot; b += 1) ds.push(d(ps.map(() => ps[Math.floor(rand() * ps.length)])));
    return { poems: ps.length, a: +(ps.reduce((s, p) => s + mean(armsA, p), 0) / ps.length).toFixed(3), b: +(ps.reduce((s, p) => s + mean(armsB, p), 0) / ps.length).toFixed(3), diff: +d(ps).toFixed(3), ci95: [+pct(ds, 0.025).toFixed(3), +pct(ds, 0.975).toFixed(3)] };
  };
  const females = ['sul', 'aut'].filter((a) => arms.includes(a));
  const sex = {
    enceladus_male: byArm.enc || null,
    sulafat_female: byArm.sul || null,
    autonoe_female: byArm.aut || null,
    maleVsFemalePooled: females.length && arms.includes('enc') ? paired(['enc'], females) : null,
    encVsSulafat: arms.includes('enc') && arms.includes('sul') ? paired(['enc'], ['sul']) : null,
    encVsAutonoe: arms.includes('enc') && arms.includes('aut') ? paired(['enc'], ['aut']) : null,
    sulafatVsAutonoe: arms.includes('sul') && arms.includes('aut') ? paired(['sul'], ['aut']) : null,
  };
  // normal vs batch: ship agreement per poem against each normal take, and which one was starred best
  const normalBatch = (() => {
    if (!arms.includes('batch')) return null;
    const get = (arm, take) => Object.fromEntries(rows.filter((r) => r.arm === arm && (take == null || r.take === take)).map((r) => [r.poemId, r.yes]));
    const b = get('batch');
    const out = { batchRate: byArm.batch, vsNormal: paired(['batch'], ['enc']), agreement: {} };
    for (const t of [1, 2]) {
      const n = get('enc', t);
      const ps = Object.keys(b).filter((p) => n[p] != null);
      out.agreement[`batch_vs_enc_t${t}`] = { poems: ps.length, agree: ps.filter((p) => b[p] === n[p]).length };
    }
    const bestOf = Object.values(results.best || {}).map((id) => takes[id]).filter(Boolean);
    const pairedBest = Object.entries(results.best || {}).filter(([p]) => rows.some((r) => r.poemId === p && r.arm === 'batch'));
    out.best = {
      poemsWithBatch: pairedBest.length,
      batch: pairedBest.filter(([, id]) => takes[id]?.arm === 'batch').length,
      enc: pairedBest.filter(([, id]) => takes[id]?.arm === 'enc').length,
      other: pairedBest.filter(([, id]) => !['batch', 'enc'].includes(takes[id]?.arm)).length,
      allBestByArm: Object.fromEntries([...new Set(bestOf.map((t) => t.arm))].map((a) => [a, bestOf.filter((t) => t.arm === a).length])),
    };
    return out;
  })();
  const vs = (a, b) => (arms.includes(a) && arms.includes(b) ? { [a]: byArm[a], [b]: byArm[b], paired: paired([a], [b]) } : null);
  const consistency = (() => {
    const per = {};
    for (const r of rows.filter((x) => x.arm === 'enc')) (per[r.poemId] ||= {})[`t${r.take}`] = r.yes;
    const ps = Object.entries(per).filter(([, v]) => v.t1 != null && v.t2 != null);
    return { poems: ps.length, agree: ps.filter(([, v]) => v.t1 === v.t2).length, disagree: ps.filter(([, v]) => v.t1 !== v.t2).map(([p, v]) => ({ poemId: p, ...v })), perPoem: Object.fromEntries(ps) };
  })();
  const bestByArm = {};
  for (const id of Object.values(results.best || {})) if (takes[id]) bestByArm[takes[id].arm] = (bestByArm[takes[id].arm] || 0) + 1;
  const poemRates = {};
  for (const r of rows) ((poemRates[r.poemId] ||= {})[r.arm] ||= []).push(r.yes ? 1 : 0);
  return {
    round: results.round,
    answered: rows.length,
    unanswered,
    byArm,
    maleVsFemale: sex,
    normalVsBatch: normalBatch,
    temp01VsDefault: vs('enc01', 'enc'),
    liteVsFlash: vs('lite', 'enc'),
    takeConsistencyEnceladus: consistency,
    bestByArm,
    perPoemShip: Object.fromEntries(Object.entries(poemRates).map(([p, o]) => [p, Object.fromEntries(Object.entries(o).map(([a, v]) => [a, `${v.reduce((x, y) => x + y, 0)}/${v.length}`]))])),
  };
}

const fmtR = (r) => (r ? `${r.rate} (${r.yes}/${r.n}) [${r.ci95[0]}, ${r.ci95[1]}]` : 'n/a');
const fmtD = (d) => (d && d.diff != null ? `${d.a ?? ''}${d.a != null ? ' vs ' + d.b + ', ' : ''}diff ${d.diff} [${d.ci95[0]}, ${d.ci95[1]}] over ${d.poems} poems` : 'n/a');
export function toMarkdown(r) {
  const o = [`Round ${r.round} ship report: ${r.answered} answered, ${r.unanswered} unanswered. Rates: yes share with Wilson 95% interval. Differences: paired by poem, bootstrap-over-poems 95% interval.`, ''];
  o.push('### Ship rate by arm', '', '| Arm | Ship rate (yes/n) [95% CI] |', '|---|---|');
  for (const [a, v] of Object.entries(r.byArm)) o.push(`| ${a} | ${fmtR(v)} |`);
  const m = r.maleVsFemale;
  o.push('', '### Male vs female', '', `- Enceladus (male): ${fmtR(m.enceladus_male)}`, `- Sulafat (female): ${fmtR(m.sulafat_female)}`, `- Autonoe (female): ${fmtR(m.autonoe_female)}`);
  o.push(`- Enceladus minus both female voices pooled: ${fmtD(m.maleVsFemalePooled)}`, `- Enceladus minus Sulafat: ${fmtD(m.encVsSulafat)}`, `- Enceladus minus Autonoe: ${fmtD(m.encVsAutonoe)}`, `- Sulafat minus Autonoe: ${fmtD(m.sulafatVsAutonoe)}`);
  const b = r.normalVsBatch;
  o.push('', '### Normal vs batch (Enceladus)');
  if (b) o.push(`- batch ship rate: ${fmtR(b.batchRate)}`, `- batch minus normal (paired): ${fmtD(b.vsNormal)}`, `- ship agreement batch vs enc t1: ${b.agreement.batch_vs_enc_t1.agree}/${b.agreement.batch_vs_enc_t1.poems}; vs enc t2: ${b.agreement.batch_vs_enc_t2.agree}/${b.agreement.batch_vs_enc_t2.poems}`, `- best picks on poems that have a batch take: batch ${b.best.batch}, enc ${b.best.enc}, other ${b.best.other} (of ${b.best.poemsWithBatch})`);
  else o.push('- no batch takes answered');
  o.push('', '### Temperature 0.1 vs default (Enceladus, 2 poems)', '', r.temp01VsDefault ? `- 0.1: ${fmtR(r.temp01VsDefault.enc01)}; default on the same arm overall: ${fmtR(r.temp01VsDefault.enc)}; paired on the shared poems: ${fmtD(r.temp01VsDefault.paired)}` : '- not answered');
  o.push('', '### Flash-Lite vs Flash (Enceladus)', '', r.liteVsFlash ? `- Lite: ${fmtR(r.liteVsFlash.lite)}; Flash: ${fmtR(r.liteVsFlash.enc)}; paired: ${fmtD(r.liteVsFlash.paired)}` : '- not answered');
  const c = r.takeConsistencyEnceladus;
  o.push('', '### Enceladus take consistency (t1 vs t2 ship answer)', '', `- same answer on ${c.agree}/${c.poems} poems`, ...c.disagree.map((d) => `- disagree on ${d.poemId}: t1 ${d.t1 ? 'yes' : 'no'}, t2 ${d.t2 ? 'yes' : 'no'}`));
  o.push('', `### Best-for-poem stars by arm: ${JSON.stringify(r.bestByArm)}`);
  return o.join('\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  const opt = (n, d) => {
    const i = argv.indexOf(`--${n}`);
    return i >= 0 ? argv[i + 1] : d;
  };
  const file = argv.find((a, i) => !a.startsWith('--') && !(i > 0 && argv[i - 1].startsWith('--')));
  if (!file) {
    console.error('usage: ship-report.mjs results.json [--out ship-report.json] [--boot 2000]');
    process.exit(2);
  }
  const res = shipReport(JSON.parse(fs.readFileSync(file, 'utf8')), { boot: Number(opt('boot', 2000)) });
  const out = opt('out', path.join(path.dirname(path.resolve(file)), 'ship-report.json'));
  fs.writeFileSync(out, JSON.stringify(res, null, 2));
  console.log(toMarkdown(res));
  console.error(`wrote ${out}`);
}
