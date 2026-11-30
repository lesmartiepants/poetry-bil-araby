// node --test voice-optimization/optimizer/review-server.test.mjs
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const TOKEN = 'testtoken123';
let root;
let port;
let child;

const freePort = () => new Promise((res) => {
  const s = net.createServer().listen(0, () => {
    const p = s.address().port;
    s.close(() => res(p));
  });
});
const get = (p, opts) => fetch(`http://127.0.0.1:${port}${p}`, opts);

before(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'rvroot-'));
  fs.mkdirSync(path.join(root, 'optimizer', 'runs', 'A-r4'), { recursive: true });
  fs.writeFileSync(path.join(root, 'optimizer', 'runs', 'A-r4', 'review.html'), '<html>ok</html>');
  fs.writeFileSync(path.join(root, 'optimizer', 'runs', 'A-r4', 'clip.m4a'), Buffer.from('0123456789'));
  fs.writeFileSync(path.join(path.dirname(root), 'secret-outside.txt'), 'nope');
  port = await freePort();
  child = spawn('node', [path.join(here, 'review-server.mjs')], { env: { ...process.env, REVIEW_ROOT: root, REVIEW_TOKEN: TOKEN, REVIEW_PORT: String(port) }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((res) => child.stdout.on('data', (d) => /localhost:/.test(String(d)) && res()));
});
after(() => child.kill());

test('no token or a wrong token gets 403, for pages and audio', async () => {
  assert.equal((await get('/optimizer/runs/A-r4/review.html')).status, 403);
  assert.equal((await get('/optimizer/runs/A-r4/review.html?t=wrong')).status, 403);
  assert.equal((await get('/optimizer/runs/A-r4/clip.m4a')).status, 403);
  assert.equal((await get('/save/4', { method: 'POST', body: '{}' })).status, 403);
});

test('the right token gets 200, content types, and range requests work', async () => {
  const r = await get(`/optimizer/runs/A-r4/review.html?t=${TOKEN}`);
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /text\/html/);
  assert.equal(await r.text(), '<html>ok</html>');
  const a = await get(`/optimizer/runs/A-r4/clip.m4a?t=${TOKEN}`, { headers: { range: 'bytes=2-5' } });
  assert.equal(a.status, 206);
  assert.equal(a.headers.get('content-range'), 'bytes 2-5/10');
  assert.equal(await a.text(), '2345');
});

test('path traversal is refused, however it is encoded', async () => {
  for (const p of [`/..%2fsecret-outside.txt?t=${TOKEN}`, `/%2e%2e/secret-outside.txt?t=${TOKEN}`, `/optimizer/..%2f..%2fsecret-outside.txt?t=${TOKEN}`, `/optimizer/runs/..%2f..%2f..%2fsecret-outside.txt?t=${TOKEN}`, `/%00?t=${TOKEN}`]) {
    const r = await get(p);
    assert.ok([403, 404].includes(r.status), `${p} -> ${r.status}`);
    assert.ok(!(await r.text()).includes('nope'));
  }
  // raw (unencoded) dot segments are normalised by fetch, so send one over a raw socket too
  const raw = await new Promise((res) => {
    const s = net.connect(port, '127.0.0.1', () => s.write(`GET /../secret-outside.txt?t=${TOKEN} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`));
    let out = '';
    s.on('data', (d) => (out += d));
    s.on('end', () => res(out));
  });
  assert.match(raw, /^HTTP\/1\.1 (403|404)/);
  assert.ok(!raw.includes('nope'));
});

test('POST /save/4 writes results-user.json and backs up the previous version', async () => {
  const dir = path.join(root, 'optimizer', 'runs', 'A-r4');
  const r1 = await get(`/save/4?t=${TOKEN}`, { method: 'POST', body: JSON.stringify({ round: 4, ship: { a: true } }), headers: { 'content-type': 'application/json' } });
  assert.equal(r1.status, 200);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'results-user.json'), 'utf8')).ship, { a: true });
  const r2 = await get(`/save/4?t=${TOKEN}`, { method: 'POST', body: JSON.stringify({ round: 4, ship: { a: true, b: false } }) });
  assert.equal(r2.status, 200);
  const backups = fs.readdirSync(dir).filter((f) => /^results-user\..+\.json$/.test(f));
  assert.equal(backups.length, 1);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, backups[0]), 'utf8')).ship, { a: true });
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'results-user.json'), 'utf8')).ship, { a: true, b: false });
  assert.equal((await get(`/save/4?t=${TOKEN}`, { method: 'POST', body: 'not json' })).status, 400);
  assert.equal((await get(`/save/9?t=${TOKEN}`, { method: 'POST', body: '{}' })).status, 404);
  assert.equal((await get(`/save/4?t=${TOKEN}`)).status, 405);
});

test('POST /save/B-r1 writes runs/B-r1/results-user.json and never touches A-r1', async () => {
  const b = path.join(root, 'optimizer', 'runs', 'B-r1');
  const a = path.join(root, 'optimizer', 'runs', 'A-r1');
  fs.mkdirSync(b, { recursive: true });
  fs.mkdirSync(a, { recursive: true });
  const r = await get(`/save/B-r1?t=${TOKEN}`, { method: 'POST', body: JSON.stringify({ round: 1, track: 'B', comparisons: [] }) });
  assert.equal(r.status, 200);
  assert.equal(JSON.parse(fs.readFileSync(path.join(b, 'results-user.json'), 'utf8')).track, 'B');
  assert.ok(!fs.existsSync(path.join(a, 'results-user.json')));
});
