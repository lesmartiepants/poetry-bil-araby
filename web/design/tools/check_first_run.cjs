// Checks the first-run mocks built by build_first_run.py.
//
//   node web/design/tools/check_first_run.cjs shots            screenshot every frame at key moments
//   node web/design/tools/check_first_run.cjs shots '{"OBTourAround":[2000,5000]}'   chosen frames and times (ms)
//   node web/design/tools/check_first_run.cjs click            click through O.9 from arrival to tonight's poem
//
// Screenshots go to web/design/screenshots/first-run/ (gitignored). Page errors are printed and
// make the run exit non-zero. Needs Playwright (npm install); set PW_CHROMIUM to use a specific
// Chromium binary instead of Playwright's own.
const path = require('path');
const fs = require('fs');
let chromium;
try { ({ chromium } = require('@playwright/test')); } catch { ({ chromium } = require('playwright')); }

const CANVAS = path.join(__dirname, '..', 'canvas');
const OUT = path.join(__dirname, '..', 'screenshots', 'first-run');
const url = (f) => 'file://' + path.join(CANVAS, f + '.dc.html');
const launch = () => chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});

const DEFAULT_PLAN = {
  OBArrival: [1500, 5200], OBArrivalSignin: [8500], OBName: [2600, 4300], OBReading: [1500, 4000, 8200],
  OBReciter: [1400, 3800], OBPage: [1200, 3800, 6200], OBTourPoem: [2500, 5200, 9800],
  OBTourChosen: [2000, 7800], OBTourAround: [2000, 5000, 8500], OBThreshold: [2500, 5000],
  OBReciterSix: [1400], OBReciterMany: [1400], OBReciterPortrait: [1400], OBTourGloss: [9000],
  OBTourAroundApp: [2000, 5000, 8500], OBTourAroundKeep2: [3300, 5000], OBPatterns: [2500],
};

async function shots(plan) {
  fs.mkdirSync(OUT, { recursive: true });
  const b = await launch();
  let failed = false;
  for (const [f, times] of Object.entries(plan)) {
    const big = f === 'OBPatterns';
    const p = await b.newPage({ viewport: big ? { width: 2000, height: 1624 } : { width: 390, height: 844 }, deviceScaleFactor: big ? 0.6 : 1 });
    const errs = [];
    p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(url(f));
    let t0 = 0;
    for (const t of times) {
      await p.waitForTimeout(t - t0);
      t0 = t;
      await p.screenshot({ path: path.join(OUT, `${f}-${t}.png`) });
    }
    if (errs.length) { failed = true; console.log(f, 'ERR', errs); }
    await p.close();
  }
  await b.close();
  console.log(`screenshots in ${path.relative(process.cwd(), OUT)}`);
  return failed;
}

async function click() {
  fs.mkdirSync(OUT, { recursive: true });
  const b = await launch();
  const p = await b.newPage({ viewport: { width: 390, height: 844 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(url('OBPrototype'));
  await p.waitForTimeout(800);
  const step = () => p.$eval('#ph', (e) => e.dataset.step);
  await p.mouse.click(195, 400); await p.waitForTimeout(400); // fast-forward the arrival
  await p.click('#signinlink'); await p.waitForTimeout(500);
  console.log('sign-in drawer open', await p.$eval('#ph', (e) => e.classList.contains('signin')));
  await p.click('#sinot'); await p.waitForTimeout(500);
  await p.click('#comein'); await p.waitForTimeout(900);
  console.log('after come in', await step());
  await p.keyboard.type('Layla'); await p.waitForTimeout(300);
  console.log('greeting', await p.$eval('#gar', (e) => e.textContent));
  await p.click('.s1 .nx'); await p.waitForTimeout(600);
  await p.click('.lens [data-l="3"]'); await p.waitForTimeout(400);
  await p.click('.s2 .nx'); await p.waitForTimeout(600);
  await p.click('[data-v="0"]'); await p.waitForTimeout(500);
  await p.click('.s3 .nx'); await p.waitForTimeout(600);
  await p.click('.sw[data-t="indigo"]'); await p.waitForTimeout(700);
  await p.click('.s4 .nx'); await p.waitForTimeout(600);
  console.log('tour', await step(), 'rings lit', await p.$$eval('#pm .r.on', (e) => e.length));
  await p.click('#skip'); await p.waitForTimeout(1500);
  console.log('threshold', await step(), await p.$eval('.sum', (e) => e.innerText.replace(/\s+/g, ' ')));
  await p.screenshot({ path: path.join(OUT, 'proto-threshold.png') });
  await p.click('#readnow'); await p.waitForTimeout(900);
  const end = await step();
  console.log('end', end, await p.$eval('#tgreet', (e) => e.textContent));
  await p.screenshot({ path: path.join(OUT, 'proto-tonight.png') });
  console.log('errors', errs);
  await b.close();
  return errs.length > 0 || end !== '9';
}

(async () => {
  const [mode, arg] = process.argv.slice(2);
  let failed;
  if (mode === 'shots') failed = await shots(arg ? JSON.parse(arg) : DEFAULT_PLAN);
  else if (mode === 'click') failed = await click();
  else { console.log('usage: check_first_run.cjs shots [plan-json] | click'); process.exit(2); }
  process.exit(failed ? 1 : 0);
})();
