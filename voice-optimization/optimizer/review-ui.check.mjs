#!/usr/bin/env node
// Browser check of the ship review page (WebKit and Chromium) against review-server.mjs, on synthetic data.
//   node voice-optimization/optimizer/review-ui.check.mjs [--audio <some .m4a>]
// Playwright comes from the main checkout's web/node_modules. Exits non-zero when any check fails.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn, execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { shipHtml } from './lib/shipreview.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const audioSrc = argv.includes('--audio') ? argv[argv.indexOf('--audio') + 1] : '/Users/siraj/github/poetry-bil-araby/voice-optimization/optimizer/runs/A-r3/Ar3-aut-19081-Autonoe-t1.m4a';
// Playwright's Chromium has no AAC decoder, so the fixture uses WAV (the real page serves m4a, fine in real browsers)
const wav = path.join(os.tmpdir(), 'rvfix-source.wav');
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', audioSrc, '-t', '20', wav]);
const { chromium, webkit } = createRequire('/Users/siraj/github/poetry-bil-araby/web/package.json')('playwright');

// ---- fixture: 4 poems x 3 arms (X, Y, Z) x 2 takes = 24 clips, long enough audio to test resume
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rvfix-'));
const dir = path.join(root, 'optimizer', 'runs', 'A-r4');
fs.mkdirSync(dir, { recursive: true });
const LINES = Array.from({ length: 8 }, (_, i) => `سطر تجريبي رقم ${i + 1} من القصيدة الطويلة`);
const groups = [];
for (let p = 1; p <= 4; p += 1) {
  const takes = [];
  for (const arm of ['X', 'Y', 'Z']) for (let t = 1; t <= 2; t += 1) {
    const id = `p${p}-${arm}-t${t}`;
    fs.copyFileSync(wav, path.join(dir, `${id}.wav`));
    takes.push({ id, src: `${id}.wav`, arm, voice: 'V', temp: 'default', model: 'm', via: 'rest', take: t });
  }
  groups.push({ poemId: String(p), title: `Poem ${p}`, poet: 'Poet', feeling: 'test', lines: LINES, english: LINES.map((_, i) => `English line ${i + 1}`), takes });
}
fs.writeFileSync(path.join(dir, 'review.html'), shipHtml({ round: 4, track: 'A', groups }));

const TOKEN = 'checktoken';
const freePort = () => new Promise((res) => { const s = net.createServer().listen(0, () => { const p = s.address().port; s.close(() => res(p)); }); });
const port = await freePort();
const server = spawn('node', [path.join(here, 'review-server.mjs')], { env: { ...process.env, REVIEW_ROOT: root, REVIEW_TOKEN: TOKEN, REVIEW_PORT: String(port) }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((res) => server.stdout.on('data', (d) => /localhost:/.test(String(d)) && res()));
const URL_ = `http://127.0.0.1:${port}/optimizer/runs/A-r4/review.html?t=${TOKEN}`;

let failures = 0;
const check = (name, ok, extra = '') => {
  if (!ok) failures += 1;
  console.log(`  ${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' ' + extra : ''}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const KEY = 'review-ship-A-4';

for (const [name, type] of [['chromium', chromium], ['webkit', webkit]]) {
  console.log(`== ${name}`);
  const browser = await type.launch(name === 'chromium' ? { args: ['--autoplay-policy=no-user-gesture-required'] } : {});
  try {
    // ---- 1. M/N record and advance; number keys resume; scroll stability; auto-save
    {
      fs.rmSync(path.join(dir, 'results-user.json'), { force: true });
      const ctx = await browser.newContext({ viewport: { width: 420, height: 800 } });
      const pg = await ctx.newPage();
      await pg.goto(URL_);
      await pg.evaluate(() => localStorage.clear());
      await pg.reload();
      const cur = () => pg.textContent('#big');
      check('starts on clip 1', (await cur()) === '1');
      await pg.keyboard.press('m');
      let r = await pg.evaluate(() => window.__results());
      check('M records YES for clip 1', r.ship['p1-X-t1'] === true);
      check('...and advances to clip 2', (await cur()) === '2');
      await sleep(400);
      const playing2 = await pg.evaluate(() => !document.querySelectorAll('audio')[1].paused);
      check('...and auto-plays clip 2', playing2);
      await pg.keyboard.press('n');
      r = await pg.evaluate(() => window.__results());
      check('N records NO for clip 2', r.ship['p1-X-t2'] === false);
      check('...and advances to clip 3', (await cur()) === '3');
      // number keys: resume, not restart
      await pg.keyboard.press('5');
      await pg.waitForFunction(() => document.querySelectorAll('audio')[4].currentTime > 1, null, { timeout: 8000 }).catch(() => {});
      await pg.keyboard.press('6');
      const t5 = await pg.evaluate(() => document.querySelectorAll('audio')[4].currentTime);
      check('clip 5 played before we left it', t5 > 0.8, `(currentTime ${t5.toFixed(2)})`);
      check('jumping to 6 paused clip 5', await pg.evaluate(() => document.querySelectorAll('audio')[4].paused));
      await sleep(600);
      await pg.keyboard.press('5');
      await sleep(300);
      const t5b = await pg.evaluate(() => document.querySelectorAll('audio')[4].currentTime);
      check('returning to clip 5 resumes (does not restart)', t5b >= t5 - 0.05, `(was ${t5.toFixed(2)}, now ${t5b.toFixed(2)})`);
      check('clip 5 is playing, clip 6 paused', await pg.evaluate(() => { const a = document.querySelectorAll('audio'); return !a[4].paused && a[5].paused; }));
      await pg.keyboard.press('r');
      await sleep(200);
      const t5c = await pg.evaluate(() => document.querySelectorAll('audio')[4].currentTime);
      check('R replays from the start', t5c < t5b && t5c < 1, `(${t5c.toFixed(2)})`);
      // clicks must not jump the scroll
      await pg.keyboard.press('1');
      await pg.evaluate(() => scrollTo(0, 260));
      const before = await pg.evaluate(() => scrollY);
      // a real mouse click on a YES button that is already on screen (pg.click would scroll by itself)
      const pt = await pg.evaluate(() => { for (const b of document.querySelectorAll('.ship .y')) { const r = b.getBoundingClientRect(); if (r.top > 120 && r.bottom < innerHeight - 60) return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; } return null; });
      check('a YES button is visible to click', !!pt);
      await pg.mouse.click(pt.x, pt.y);
      await sleep(250);
      const after = await pg.evaluate(() => scrollY);
      check('clicking YES does not move the scroll position', Math.abs(after - before) < 2, `(${before} -> ${after})`);
      // auto-save
      await sleep(900);
      const saved = await pg.textContent('#saved');
      check('page shows "saved"', /saved/.test(saved), `("${saved.trim()}")`);
      const file = path.join(dir, 'results-user.json');
      const onDisk = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
      check('auto-save wrote results-user.json with the answers', !!onDisk && onDisk.ship['p1-X-t1'] === true && onDisk.ship['p1-X-t2'] === false, onDisk ? `(${Object.keys(onDisk.ship).length} answers)` : '');
      check('audio loaded through the token (duration known)', await pg.evaluate(() => document.querySelectorAll('audio')[0].duration > 1));
      await ctx.close();
    }
    // ---- 2. skip settled arms, on synthetic answers: arm X answered 5 yes + 1 no across poems 1-3
    {
      const seed = { ship: { 'p1-X-t1': true, 'p1-X-t2': true, 'p2-X-t1': true, 'p2-X-t2': true, 'p3-X-t1': true, 'p3-X-t2': false }, best: {}, chips: {}, notes: {}, settled: {} };
      const ctx = await browser.newContext({ viewport: { width: 420, height: 800 } });
      await ctx.addInitScript(([k, s]) => { if (!localStorage.getItem(k)) localStorage.setItem(k, JSON.stringify(s)); }, [KEY, seed]);
      const pg = await ctx.newPage();
      await pg.goto(URL_);
      let r = await pg.evaluate(() => window.__results());
      check('arm X is recorded as settled (6 answered, 5 yes)', !!r.settled.X && r.settled.X.n === 6 && r.settled.X.yes === 5, JSON.stringify(r.settled));
      const note = await pg.textContent('#skipnote');
      check('the page says how many clips it is skipping', /skipping 2 clips from settled options/.test(note), `("${note}")`);
      for (let i = 0; i < 3; i += 1) await pg.keyboard.press('ArrowRight'); // poem 4
      const first = await pg.textContent('#big');
      check('on poem 4 the cursor starts past the skipped X clips', first === '3', `(clip ${first})`);
      const skippedMarked = await pg.evaluate(() => [...document.querySelectorAll('.clip')].slice(0, 2).every((c) => c.classList.contains('skipped')));
      check('skipped clips are marked', skippedMarked);
      await pg.keyboard.press('m');
      await pg.keyboard.press('n');
      r = await pg.evaluate(() => window.__results());
      check('auto-advance answered Y then moved on without visiting X', r.ship['p4-Y-t1'] === true && r.ship['p4-Y-t2'] === false && r.ship['p4-X-t1'] === undefined);
      await pg.keyboard.press('1');
      check('a skipped clip is still reachable by number key', (await pg.textContent('#big')) === '1');
      await pg.click('#skiptoggle');
      check('turning the toggle off removes the skip note', (await pg.textContent('#skipnote')) === '' || /no clips/.test(await pg.textContent('#skipnote')));
      await ctx.close();
    }
  } finally {
    await browser.close();
  }
}
server.kill();
console.log(failures ? `\n${failures} check(s) FAILED` : '\nall checks passed');
process.exit(failures ? 1 : 0);
