#!/usr/bin/env node
// Records or checks what each public URL of the site does: status, redirect,
// which app shell answered, and the link-preview tags chat apps see.
//
//   node scripts/cutover-check.mjs <base-url> --out baseline.json        record
//   node scripts/cutover-check.mjs <base-url> --expect web-primary \
//        [--baseline baseline.json] [--out result.json]                  check
//
// --expect web-primary asserts the layout after the cut-over: the new app (web/)
// at /, the old app at /old, /new and /poem links redirected to /p/:id. With
// --baseline, URLs the cut-over must not change are compared to the recording.
// Exits 1 when any check fails. Read-only: it only sends GET requests.

import { writeFileSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const args = process.argv.slice(2);
const base = (args.find((a) => !a.startsWith('--')) ?? '').replace(/\/$/, '');
const opt = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
if (!base) {
  console.error('usage: cutover-check.mjs <base-url> [--out f] [--expect web-primary] [--baseline f]');
  process.exit(2);
}
const POEM = opt('poem') ?? '85954'; // "To My Mother": curated, served, has a recording.
const PREVIEW_UA = 'facebookexternalhit/1.1';
// Vercel deployment protection on previews: pass a bypass token when set.
const bypass = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
const headers = (ua) => ({
  'user-agent': ua ?? 'cutover-check/1.0',
  ...(bypass ? { 'x-vercel-protection-bypass': bypass } : {}),
});

// Which app answered: the two shells have different titles.
function shellOf(html) {
  const title = /<title>([^<]*)<\/title>/i.exec(html)?.[1] ?? '';
  if (title === 'poetry بالعربي') return 'web';
  if (title.includes('Poetry Bil-Araby')) return 'old';
  return title ? `other:${title.slice(0, 40)}` : 'none';
}

async function probe(path, ua) {
  // Chat-app crawlers follow redirects, so previews are read where the link lands.
  const res = await fetch(base + path, { redirect: ua === PREVIEW_UA ? 'follow' : 'manual', headers: headers(ua) });
  const location = res.headers.get('location');
  const type = (res.headers.get('content-type') ?? '').split(';')[0];
  let body = '';
  if (res.status < 300 || res.status >= 400) body = await res.text().catch(() => '');
  const out = { path, status: res.status, type };
  if (location) out.location = location.replace(base, '');
  if (type === 'text/html') out.shell = shellOf(body);
  if (body && type !== 'text/html') out.sha = createHash('sha256').update(body).digest('hex').slice(0, 12);
  if (ua === PREVIEW_UA) {
    const tag = (p) => new RegExp(`property="og:${p}" content="([^"]*)"`).exec(body)?.[1];
    out.og = { title: tag('title'), image: tag('image')?.replace(/^https?:\/\/[^/]+/, '') };
  }
  if (path === '/sw.js') out.killSwitch = /registration\.unregister\(\)/.test(body);
  return out;
}

// Follow redirects (as a browser would) and report where a path lands.
async function land(path) {
  let current = path;
  for (let hop = 0; hop < 5; hop++) {
    const r = await probe(current);
    if (r.status >= 300 && r.status < 400 && r.location) {
      current = r.location.startsWith('http') ? new URL(r.location).pathname : r.location;
      continue;
    }
    return { from: path, to: current, status: r.status, shell: r.shell };
  }
  return { from: path, to: current, status: 0, shell: 'redirect-loop' };
}

const paths = [
  '/', '/old', `/old/poem/${POEM}`,
  `/p/${POEM}`, '/explore/feelings', '/you',
  '/new', '/new/', `/new/p/${POEM}`, '/new/explore/feelings', '/new/you',
  `/poem/${POEM}`,
  '/privacy.html', '/terms.html', '/manifest.json', '/favicon.svg', '/link-preview.png', '/sw.js',
  '/design-review/', '/geometric-explorer', `/api/og/${POEM}`, '/tts-lab', '/enjoyability',
];

const probes = [];
for (const p of paths) probes.push(await probe(p));
const landings = [];
for (const p of ['/', `/p/${POEM}`, `/new/p/${POEM}`, `/poem/${POEM}`, '/new', '/old/', `/old/poem/${POEM}`]) {
  landings.push(await land(p));
}
const previews = [];
for (const p of [`/p/${POEM}`, `/new/p/${POEM}`, `/poem/${POEM}`]) previews.push(await probe(p, PREVIEW_UA));

const result = { base, at: new Date().toISOString(), poem: POEM, probes, landings, previews };
const outFile = opt('out');
if (outFile) writeFileSync(outFile, JSON.stringify(result, null, 2));

const failures = [];
const check = (ok, what) => {
  if (!ok) failures.push(what);
};

if (opt('expect') === 'web-primary') {
  const byPath = Object.fromEntries(probes.map((p) => [p.path, p]));
  const landed = Object.fromEntries(landings.map((l) => [l.from, l]));
  for (const p of ['/', `/p/${POEM}`, '/explore/feelings', '/you']) {
    check(byPath[p].status === 200 && byPath[p].shell === 'web', `${p} should serve the new app (got ${byPath[p].status} ${byPath[p].shell})`);
  }
  for (const p of ['/old', `/old/poem/${POEM}`]) {
    check(byPath[p].status === 200 && byPath[p].shell === 'old', `${p} should serve the old app (got ${byPath[p].status} ${byPath[p].shell})`);
  }
  for (const [from, to] of [[`/new/p/${POEM}`, `/p/${POEM}`], [`/poem/${POEM}`, `/p/${POEM}`], ['/new', '/']]) {
    const r = byPath[from];
    check([301, 308].includes(r.status) && r.location === to, `${from} should redirect permanently to ${to} (got ${r.status} ${r.location ?? ''})`);
    check(landed[from]?.shell === 'web', `${from} should land on the new app (landed ${landed[from]?.to} ${landed[from]?.shell})`);
  }
  // Open-redirect probes: no rule may send /new/<…> to another site.
  for (const evil of ['/new//evil.example', '/new/%2F%2Fevil.example', '/new/%5Cevil.example', '/new/%5C%5Cevil.example']) {
    const res = await fetch(base + evil, { redirect: 'manual', headers: headers() });
    const loc = res.headers.get('location') ?? '';
    const target = loc ? new URL(loc, base + '/') : null;
    check(!target || target.origin === new URL(base).origin, `${evil} redirects off-site to ${loc}`);
  }
  // A tab left open across a deploy asks for old hashed chunks: they must 404, not come back as the app page.
  for (const missing of ['/assets/missing-chunk.js', '/old/assets/missing-chunk.js']) {
    const res = await fetch(base + missing, { redirect: 'manual', headers: headers() });
    check(res.status === 404, `${missing} should be 404 (got ${res.status})`);
  }
  check(landed['/old/']?.shell === 'old', `/old/ should land on the old app (landed ${landed['/old/']?.to} ${landed['/old/']?.shell})`);
  for (const p of ['/privacy.html', '/terms.html', '/manifest.json', '/favicon.svg', '/link-preview.png']) {
    check(byPath[p].status === 200, `${p} should answer 200 (got ${byPath[p].status})`);
  }
  check(byPath['/sw.js'].status === 200 && byPath['/sw.js'].killSwitch, '/sw.js should be the self-unregistering kill switch');
  for (const pv of previews) {
    check(pv.og?.image === `/api/og/${POEM}`, `${pv.path} preview should use the poem card (og:image ${pv.og?.image})`);
  }

  const baselineFile = opt('baseline');
  if (baselineFile) {
    const before = JSON.parse(readFileSync(baselineFile, 'utf8'));
    const was = Object.fromEntries(before.probes.map((p) => [p.path, p]));
    // These must behave exactly as before the cut-over.
    for (const p of ['/design-review/', '/geometric-explorer', `/api/og/${POEM}`, '/tts-lab', '/enjoyability', '/privacy.html', '/terms.html']) {
      check(was[p]?.status === byPath[p].status, `${p} status changed: ${was[p]?.status} → ${byPath[p].status}`);
    }
  }
}

for (const p of probes) {
  const extra = [p.location && `→ ${p.location}`, p.shell, p.killSwitch && 'kill-switch'].filter(Boolean).join(' ');
  console.log(`${String(p.status).padEnd(4)} ${p.path.padEnd(28)} ${extra}`);
}
for (const pv of previews) console.log(`preview ${pv.path.padEnd(20)} ${pv.og?.title ?? '(no og:title)'} | ${pv.og?.image ?? ''}`);
if (failures.length) {
  console.error(`\n${failures.length} check(s) failed:\n- ${failures.join('\n- ')}`);
  process.exit(1);
}
if (opt('expect')) console.log('\nAll checks passed.');
