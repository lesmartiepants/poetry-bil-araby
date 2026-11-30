#!/usr/bin/env node
/**
 * Tiny dependency-free review server for phone use. Static files rooted at the MAIN checkout's voice-optimization/,
 * plus POST /save/<round> which writes the posted results JSON to optimizer/runs/A-r<round>/results-user.json
 * (the previous file is kept as results-user.<timestamp>.json).
 *
 *   node voice-optimization/optimizer/review-server.mjs [--port 8766] [--root <dir>]
 *
 * A random token is generated at start and every request (pages, audio, saves) must carry ?t=<token>, otherwise 403,
 * so other devices on the wifi cannot browse it. Path traversal is refused and nothing outside the root is served.
 * POST /save/<n> writes runs/A-r<n>/results-user.json; /save/A-r<n> and /save/B-r<n> pick the track explicitly.
 * Binds to 0.0.0.0; prints the LAN URL. Range requests are supported (iOS Safari needs them for audio).
 */
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { MAIN_VO } from './lib/config.mjs';

const argv = process.argv.slice(2);
const opt = (n, d) => {
  const i = argv.indexOf(`--${n}`);
  return i >= 0 ? argv[i + 1] : d;
};
const PORT = Number(opt('port', process.env.REVIEW_PORT || 8766));
const ROOT = path.resolve(opt('root', process.env.REVIEW_ROOT || MAIN_VO));
const TOKEN = process.env.REVIEW_TOKEN || crypto.randomBytes(12).toString('hex');
const MAX_BODY = 5 * 1024 * 1024;
const TYPES = { '.html': 'text/html; charset=utf-8', '.json': 'application/json; charset=utf-8', '.m4a': 'audio/mp4', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.md': 'text/plain; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml' };

const safeEq = (a, b) => {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};
const send = (res, code, body, headers = {}) => {
  res.writeHead(code, { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers });
  res.end(body);
};

/** Resolve a request path under ROOT, or null when it is not allowed (traversal, NUL, outside root). */
export function resolveSafe(rawPath, root = ROOT) {
  let p;
  try {
    p = decodeURIComponent(rawPath);
  } catch {
    return null;
  }
  if (p.includes('\0') || /(^|[\\/])\.\.([\\/]|$)/.test(p) || /(^|[\\/])\.\.([\\/]|$)/.test(rawPath)) return null;
  const abs = path.resolve(root, '.' + (p.startsWith('/') ? p : `/${p}`));
  return abs === root || abs.startsWith(root + path.sep) ? abs : null;
}

function serveFile(req, res, abs) {
  let stat;
  try {
    stat = fs.statSync(abs);
  } catch {
    return send(res, 404, 'not found');
  }
  if (stat.isDirectory()) {
    const idx = path.join(abs, 'index.html');
    if (!fs.existsSync(idx)) return send(res, 404, 'not found');
    return serveFile(req, res, idx);
  }
  const type = TYPES[path.extname(abs).toLowerCase()] || 'application/octet-stream';
  const size = stat.size;
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  let start = 0;
  let end = size - 1;
  let code = 200;
  const headers = { 'content-type': type, 'accept-ranges': 'bytes' };
  if (range && (range[1] || range[2])) {
    if (range[1] === '') {
      start = Math.max(0, size - Number(range[2]));
    } else {
      start = Number(range[1]);
      if (range[2] !== '') end = Math.min(end, Number(range[2]));
    }
    if (start > end || start >= size) return send(res, 416, 'range not satisfiable', { 'content-range': `bytes */${size}` });
    code = 206;
    headers['content-range'] = `bytes ${start}-${end}/${size}`;
  }
  headers['content-length'] = end - start + 1;
  res.writeHead(code, { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(abs, { start, end }).pipe(res);
}

function handleSave(req, res, runId) {
  let size = 0;
  const chunks = [];
  let aborted = false;
  req.on('data', (c) => {
    size += c.length;
    if (size > MAX_BODY) {
      aborted = true;
      send(res, 413, 'too large');
      req.destroy();
    } else chunks.push(c);
  });
  req.on('end', () => {
    if (aborted) return;
    let json;
    try {
      json = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if (!json || typeof json !== 'object' || Array.isArray(json)) throw new Error('not an object');
    } catch {
      return send(res, 400, 'body must be a JSON object');
    }
    const dir = path.join(ROOT, 'optimizer', 'runs', runId);
    if (!fs.existsSync(dir)) return send(res, 404, `no run directory ${runId}`);
    const file = path.join(dir, 'results-user.json');
    if (fs.existsSync(file)) {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      fs.copyFileSync(file, path.join(dir, `results-user.${stamp}.json`));
    }
    fs.writeFileSync(file, JSON.stringify(json, null, 2));
    send(res, 200, JSON.stringify({ ok: true, file: path.relative(ROOT, file), answered: Object.keys(json.ship || {}).length }), { 'content-type': 'application/json' });
  });
}

export function makeServer() {
  return http.createServer((req, res) => {
    let url;
    try {
      url = new URL(req.url, 'http://x');
    } catch {
      return send(res, 400, 'bad request');
    }
    if (!safeEq(url.searchParams.get('t') || '', TOKEN)) return send(res, 403, 'forbidden');
    const m = /^\/save\/(?:([AB])-r)?(\d{1,3})$/.exec(url.pathname); // /save/4 (track A, as before), /save/A-r4, /save/B-r1
    if (m) {
      if (req.method !== 'POST') return send(res, 405, 'POST only');
      return handleSave(req, res, `${m[1] || 'A'}-r${Number(m[2])}`);
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'method not allowed');
    const abs = resolveSafe(url.pathname);
    if (!abs) return send(res, 403, 'forbidden');
    serveFile(req, res, abs);
  });
}

const lanIp = () => {
  for (const list of Object.values(os.networkInterfaces()))
    for (const i of list || []) if (i.family === 'IPv4' && !i.internal && !i.address.startsWith('169.254.')) return i.address;
  return null;
};

if (process.argv[1] && path.resolve(process.argv[1]) === new URL(import.meta.url).pathname) {
  const server = makeServer();
  server.listen(PORT, '0.0.0.0', () => {
    const ip = lanIp();
    const rel = `/optimizer/runs/${opt('run', 'A-r4')}/review.html`; // --run B-r1 prints that page's URL
    console.log(`review server: root ${ROOT}, port ${PORT}`);
    if (ip) console.log(`LAN:       http://${ip}:${PORT}${rel}?t=${TOKEN}`);
    console.log(`localhost: http://127.0.0.1:${PORT}${rel}?t=${TOKEN}`);
  });
}
export { TOKEN };
