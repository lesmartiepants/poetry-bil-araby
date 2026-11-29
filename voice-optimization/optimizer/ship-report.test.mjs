// node --test voice-optimization/optimizer/ship-report.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { shipReport, toMarkdown, wilson } from './ship-report.mjs';
import { mulberry } from './lib/pairwise.mjs';

const POEMS = ['86021', '19081', '62403', '45284', '87421', '87520', '86339', '89253'];
const P_SHIP = { enc: 0.8, sul: 0.5, aut: 0.35, enc01: 0.45, batch: 0.8, lite: 0.3 };

function synth(seed = 's', reps = 3) {
  const rand = mulberry(seed);
  const takes = {};
  const ship = {};
  const best = {};
  for (let k = 0; k < reps; k += 1)
    for (const p of POEMS) {
      const add = (arm, take, voice, temp, model, via) => {
        const id = `${k}-${arm}-${p}-t${take}`;
        takes[id] = { arm, voice, temp, model, via, poemId: `${p}`, take };
        ship[id] = rand() < P_SHIP[arm];
        return id;
      };
      add('enc', 1, 'Enceladus', 'default', 'flash', 'rest');
      add('enc', 2, 'Enceladus', 'default', 'flash', 'rest');
      add('sul', 1, 'Sulafat', 'default', 'flash', 'rest');
      add('aut', 1, 'Autonoe', 'default', 'flash', 'rest');
      add('batch', 1, 'Enceladus', 'default', 'flash', 'batch');
      add('lite', 1, 'Enceladus', 'default', 'lite', 'rest');
      if (p === '19081' || p === '62403') add('enc01', 1, 'Enceladus', '0.1', 'flash', 'rest'), add('enc01', 2, 'Enceladus', '0.1', 'flash', 'rest');
    }
  return { round: 3, mode: 'ship', ship, best, takes };
}

test('wilson interval brackets the rate and handles the extremes', () => {
  const [lo, hi] = wilson(7, 10);
  assert.ok(lo < 0.7 && hi > 0.7);
  assert.deepEqual(wilson(0, 0), null);
  assert.ok(wilson(10, 10)[1] === 1);
});

test('report recovers arm ordering, male vs female, lite vs flash, 0.1 vs default', () => {
  const r = shipReport(synth('a', 20), { boot: 300 });
  assert.ok(r.byArm.enc.rate > r.byArm.sul.rate && r.byArm.sul.rate > r.byArm.aut.rate);
  assert.ok(r.maleVsFemale.maleVsFemalePooled.diff > 0.2);
  assert.ok(r.maleVsFemale.maleVsFemalePooled.ci95[0] < r.maleVsFemale.maleVsFemalePooled.diff);
  assert.ok(r.liteVsFlash.paired.diff < -0.2);
  assert.equal(r.temp01VsDefault.paired.poems, 2, '0.1 only ran on two poems');
  assert.ok(r.temp01VsDefault.paired.diff < 0);
  assert.ok(Math.abs(r.normalVsBatch.vsNormal.diff) < 0.3, 'batch was built equal to normal');
  assert.ok(toMarkdown(r).includes('Ship rate by arm'));
});

test('take consistency counts agreement between Enceladus t1 and t2 per poem', () => {
  const takes = {};
  const ship = {};
  const rows = [['p1', true, true], ['p2', true, false], ['p3', false, false]];
  for (const [p, a, b] of rows) {
    takes[`${p}-1`] = { arm: 'enc', poemId: p, take: 1 };
    takes[`${p}-2`] = { arm: 'enc', poemId: p, take: 2 };
    ship[`${p}-1`] = a;
    ship[`${p}-2`] = b;
  }
  const r = shipReport({ round: 3, ship, takes, best: {} }, { boot: 50 });
  assert.equal(r.takeConsistencyEnceladus.agree, 2);
  assert.deepEqual(r.takeConsistencyEnceladus.disagree.map((d) => d.poemId), ['p2']);
});

test('normal vs batch: agreement and best picks, and unanswered takes are excluded', () => {
  const takes = {
    e1: { arm: 'enc', poemId: 'p', take: 1 },
    e2: { arm: 'enc', poemId: 'p', take: 2 },
    b: { arm: 'batch', poemId: 'p', take: 1 },
    x: { arm: 'lite', poemId: 'p', take: 1 },
  };
  const r = shipReport({ round: 3, ship: { e1: true, e2: false, b: true }, takes, best: { p: 'b' } }, { boot: 50 });
  assert.equal(r.unanswered, 1);
  assert.deepEqual(r.normalVsBatch.agreement.batch_vs_enc_t1, { poems: 1, agree: 1 });
  assert.deepEqual(r.normalVsBatch.agreement.batch_vs_enc_t2, { poems: 1, agree: 0 });
  assert.equal(r.normalVsBatch.best.batch, 1);
});
