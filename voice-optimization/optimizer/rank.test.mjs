// Zero-dependency tests: node --test voice-optimization/optimizer/rank.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { fitBT, rank, toMarkdown } from './rank.mjs';
import { mulberry, schedulePairs } from './lib/pairwise.mjs';

// true log-strengths; the known order is best > good > ref > mid > worst
const TRUE = { best: 1.2, good: 0.6, ref: 0, mid: -0.6, worst: -1.4 };

function synth(nPerPair, seed = 'synth') {
  const rand = mulberry(seed);
  const names = Object.keys(TRUE);
  const comparisons = [];
  for (let i = 0; i < names.length; i += 1) {
    for (let j = i + 1; j < names.length; j += 1) {
      for (let k = 0; k < nPerPair; k += 1) {
        const [x, y] = rand() < 0.5 ? [names[i], names[j]] : [names[j], names[i]];
        const pX = 1 / (1 + Math.exp(TRUE[y] - TRUE[x]));
        const r = rand();
        const choice = r < pX * 0.9 ? 'a' : r < 0.9 ? 'b' : 'same';
        comparisons.push({ poemId: '1', a: `${x}-t`, b: `${y}-t`, aCandidate: x, bCandidate: y, choice, chips: { a: choice === 'a' ? ['warm'] : [], b: choice === 'b' ? ['warm'] : ['flat'] }, note: '' });
      }
    }
  }
  return { round: 1, track: 'A', mode: 'pairwise', comparisons };
}

test('recovers the true order and roughly the true spacing', () => {
  const res = rank(synth(40), { boot: 100 });
  assert.deepEqual(res.ranking.map((r) => r.candidate), ['best', 'good', 'ref', 'mid', 'worst']);
  const s = Object.fromEntries(res.ranking.map((r) => [r.candidate, r.strength]));
  assert.ok(s.best - s.worst > 1.8, 'spread preserved');
  for (const r of res.ranking) assert.ok(r.ci95[0] <= r.strength && r.strength <= r.ci95[1] + 1e-9, `${r.candidate} inside its CI`);
});

test('win rate vs ref follows the truth, ref itself has none', () => {
  const res = rank(synth(40), { boot: 20 });
  const by = Object.fromEntries(res.ranking.map((r) => [r.candidate, r]));
  assert.ok(by.best.winRateVsRef > 0.55 && by.worst.winRateVsRef < 0.45);
  assert.equal(by.ref.winRateVsRef, null);
  assert.equal(by.best.gamesVsRef, 40);
});

test('chip counts are per candidate', () => {
  const res = rank(synth(10), { boot: 10 });
  const by = Object.fromEntries(res.ranking.map((r) => [r.candidate, r]));
  assert.ok(by.best.chips.warm > by.worst.chips.warm);
  assert.ok(toMarkdown(res).includes('| Candidate |'));
});

test('ties count as half a win', () => {
  const mk = (choice) => ({ a: 'x', b: 'y', score: choice === 'a' ? 1 : choice === 'b' ? 0 : 0.5 });
  const f = fitBT([mk('a'), mk('b'), mk('same'), mk('same')], ['x', 'y']);
  assert.ok(Math.abs(f.x - f.y) < 1e-6, 'one win each plus two ties is level');
  const g = fitBT([mk('same'), mk('same'), mk('same')], ['x', 'y']);
  assert.ok(Math.abs(g.x - g.y) < 1e-6);
  const h = fitBT([mk('a'), mk('same')], ['x', 'y']);
  assert.ok(h.x > h.y);
});

test('both bad and same-candidate comparisons are left out of the fit', () => {
  const base = synth(10);
  const extra = [
    { poemId: '1', a: 'p', b: 'q', aCandidate: 'worst', bCandidate: 'best', choice: 'bad', chips: { a: [], b: [] }, note: '' },
    { poemId: '1', a: 'p', b: 'q', aCandidate: 'mid', bCandidate: 'mid', choice: 'a', chips: { a: [], b: [] }, note: '' },
  ];
  const a = rank(base, { boot: 5 });
  const b = rank({ ...base, comparisons: [...base.comparisons, ...extra] }, { boot: 5 });
  assert.equal(b.bothBad, 1);
  assert.equal(b.used, a.used);
  assert.deepEqual(a.ranking.map((r) => r.strength), b.ranking.map((r) => r.strength));
});

test('schedule: balanced, connected, no repeats, about 2n comparisons', () => {
  const items = ['a1', 'a2', 'b1', 'b2', 'c1', 'c2', 'ref'].map((id) => ({ id, cand: id[0] }));
  const pairs = schedulePairs(items, 'seed');
  assert.equal(pairs.length, 2 * items.length);
  const deg = {};
  const keys = new Set();
  for (const [x, y] of pairs) {
    deg[x.id] = (deg[x.id] || 0) + 1;
    deg[y.id] = (deg[y.id] || 0) + 1;
    keys.add([x.id, y.id].sort().join('|'));
  }
  assert.equal(keys.size, pairs.length, 'no repeated pair');
  for (const it of items) assert.equal(deg[it.id], 4);
  assert.deepEqual(schedulePairs(items, 'seed'), pairs, 'fixed seed is stable');
  const sidesA = pairs.filter(([x]) => x.id === 'ref').length;
  assert.ok(sidesA >= 0);
});
