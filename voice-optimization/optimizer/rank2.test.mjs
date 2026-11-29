// Round 2 (voice x temperature x mood) tests: node --test voice-optimization/optimizer/rank2.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { rankRound2, round2Markdown } from './rank.mjs';
import { mulberry, scheduleBalanced } from './lib/pairwise.mjs';

const VOICES = ['Zephyr', 'Orus', 'Enceladus', 'Sulafat'];
const TEMPS = ['0.5', 'default', '1.4'];
const poolFor = () => VOICES.flatMap((v) => TEMPS.map((t) => ({ id: `${v}-${t}`, voice: v, temp: t })));

test('balanced schedule: 3 comparisons per take, a different voice and a different temperature, no repeats', () => {
  for (const seed of ['a', 'b', 'c']) {
    const items = poolFor();
    const pairs = scheduleBalanced(items, seed);
    assert.equal(pairs.length, 18, '12 takes give 18 comparisons');
    const keys = new Set(pairs.map(([x, y]) => [x.id, y.id].sort().join('|')));
    assert.equal(keys.size, pairs.length, 'no repeated pair');
    for (const it of items) {
      const opp = pairs.filter(([x, y]) => x.id === it.id || y.id === it.id).map(([x, y]) => (x.id === it.id ? y : x));
      assert.equal(opp.length, 3);
      assert.ok(opp.some((o) => o.voice !== it.voice), `${it.id} meets another voice`);
      assert.ok(opp.some((o) => o.temp !== it.temp), `${it.id} meets another temperature`);
    }
    assert.deepEqual(scheduleBalanced(items, seed), pairs, 'stable for a fixed seed');
  }
});

function synthR2(seed = 'r2') {
  const rand = mulberry(seed);
  const base = {
    grave: { Orus: 1.0, Zephyr: 0.7, Sulafat: 0.3, Enceladus: -2.0 },
    bold: { Enceladus: 1.0, Zephyr: 0.7, Sulafat: 0.3, Orus: -2.0 },
  };
  const tAdj = { '0.5': 0, default: 0, '1.4': -0.5 };
  const comparisons = [];
  const takes = {};
  const ship = {};
  for (const g of ['grave', 'bold']) {
    for (let p = 0; p < 25; p += 1) {
      const items = poolFor().map((it) => ({ ...it, id: `${g}${p}-${it.id}` }));
      for (const it of items) {
        takes[it.id] = { voice: it.voice, temp: it.temp, moodGroup: g };
        ship[it.id] = rand() < 1 / (1 + Math.exp(-(base[g][it.voice] + tAdj[it.temp])));
      }
      for (const [x, y] of scheduleBalanced(items, `${g}${p}`)) {
        const sx = base[g][x.voice] + tAdj[x.temp];
        const sy = base[g][y.voice] + tAdj[y.temp];
        const choice = rand() < 1 / (1 + Math.exp(sy - sx)) ? 'a' : 'b';
        comparisons.push({ poemId: `${g}${p}`, moodGroup: g, a: x.id, b: y.id, aCandidate: x.id, bCandidate: y.id, aVoice: x.voice, bVoice: y.voice, aTemp: x.temp, bTemp: y.temp, choice, chips: { a: [], b: [] }, note: '' });
      }
    }
  }
  return { round: 2, track: 'A', mode: 'pairwise', comparisons, ship, takes };
}

test('recovers the voice-by-mood interaction, the temperature effect and ship rates', () => {
  const res = rankRound2(synthR2(), { boot: 150 });
  const g = res.strength.byVoiceByMoodGroup;
  const top = (o) => Object.entries(o).sort((a, b) => b[1].strength - a[1].strength)[0][0];
  assert.equal(top(g.grave), 'Orus');
  assert.equal(top(g.bold), 'Enceladus');
  assert.ok(res.strength.byTemperature['1.4'].strength < res.strength.byTemperature['0.5'].strength - 0.2, 'hot temperature is worse');
  assert.ok(res.shipRate.byVoiceGroup['Orus|grave'].rate > res.shipRate.byVoiceGroup['Orus|bold'].rate + 0.3);
  assert.ok(res.shipRate.byTemp['1.4'].rate < res.shipRate.byTemp['0.5'].rate);
  for (const t of Object.values(res.strength.byVoice)) assert.ok(t.ci95[0] <= t.strength && t.strength <= t.ci95[1] + 1e-9);
  assert.equal(res.hypothesis.Orus.verdict, 'confirmed');
  assert.equal(res.hypothesis.Enceladus.verdict, 'confirmed');
  assert.equal(res.hypothesis.Zephyr.verdict, 'confirmed');
  assert.ok(round2Markdown(res).includes('Against the starting hypothesis'));
});

test('with no signal the hypothesis comes back inconclusive', () => {
  const rand = mulberry('noise');
  const data = synthR2('noise2');
  data.comparisons = data.comparisons.map((c) => ({ ...c, choice: rand() < 0.5 ? 'a' : 'b' }));
  const res = rankRound2(data, { boot: 150 });
  assert.equal(res.hypothesis.Orus.verdict, 'inconclusive');
  assert.equal(res.hypothesis.Enceladus.verdict, 'inconclusive');
});

test('an opposite truth is reported as contradicted', () => {
  const data = synthR2('flip');
  data.comparisons = data.comparisons.map((c) => ({ ...c, moodGroup: c.moodGroup === 'grave' ? 'bold' : 'grave' }));
  const res = rankRound2(data, { boot: 150 });
  assert.equal(res.hypothesis.Orus.verdict, 'contradicted');
  assert.equal(res.hypothesis.Enceladus.verdict, 'contradicted');
});
