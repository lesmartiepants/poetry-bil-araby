#!/usr/bin/env node
// Proves web/public/sw.js removes the previous app's root service worker.
//
// Same-origin rehearsal of a returning visitor: a page registers a stand-in for
// the old Workbox worker at /sw.js (scope /, network-first page cache, a root
// precache), and a second cache stands in for the /old worker's precache. Then
// /sw.js starts serving the real kill switch; on the next visit the browser
// updates the worker. Passes when no worker controls the page, the root caches
// are gone and the /old precache is untouched.
//   node scripts/check-sw-kill-switch.mjs
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const killSwitch = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
const oldWorker = `
self.addEventListener('install', (e) => e.waitUntil(caches.open('workbox-precache-v2-' + self.registration.scope).then((c) => c.put('/precached', new Response('old')))));
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  if (e.request.mode !== 'navigate') return;
  e.respondWith(fetch(e.request).then((r) => { const copy = r.clone(); caches.open('html-navigation-cache').then((c) => c.put(e.request, copy)); return r; }));
});`;
let worker = oldWorker;
// Before the cut-over the root page is the old app, which registers the worker;
// after it, the root page is the new app, which registers none.
const oldPage = `<!doctype html><title>old app</title><script>navigator.serviceWorker.register('/sw.js', { scope: '/' });</script>`;
const newPage = `<!doctype html><title>new app</title>`;
let page = oldPage;

const server = createServer((req, res) => {
  if (req.url === '/sw.js') return res.writeHead(200, { 'content-type': 'text/javascript', 'cache-control': 'no-cache' }).end(worker);
  res.writeHead(200, { 'content-type': 'text/html' }).end(page);
}).listen(0);
const origin = `http://localhost:${server.address().port}`;

const browser = await chromium.launch();
const tab = await browser.newPage();
const failures = [];
try {
  await tab.goto(origin + '/');
  await tab.evaluate(() => navigator.serviceWorker.ready);
  await tab.reload(); // the old worker now controls the page and caches it
  await tab.evaluate(async (scope) => {
    const c = await caches.open(`workbox-precache-v2-${scope}old/`); // the /old worker's precache
    await c.put('/old/precached', new Response('keep'));
  }, origin + '/');
  const before = await tab.evaluate(async () => ({ controlled: !!navigator.serviceWorker.controller, caches: await caches.keys() }));
  if (!before.controlled) failures.push('setup: the stand-in old worker never took control');

  worker = killSwitch; // deploy: the kill switch at /sw.js and the new app at /
  page = newPage;
  await tab.reload(); // navigation triggers the update check; the kill switch then reloads the page
  // Poll (waitForFunction would treat the returned promise as truthy and stop at once).
  for (let i = 0; i < 30; i++) {
    const left = await tab.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length).catch(() => 1);
    if (left === 0) break;
    await tab.waitForTimeout(500);
  }
  await tab.reload();
  const after = await tab.evaluate(async () => ({
    controlled: !!navigator.serviceWorker.controller,
    registrations: (await navigator.serviceWorker.getRegistrations()).length,
    caches: await caches.keys(),
  }));
  console.log('before', before);
  console.log('after ', after);
  if (after.controlled) failures.push('a worker still controls the page');
  if (after.registrations) failures.push(`${after.registrations} registration(s) remain`);
  if (after.caches.includes('html-navigation-cache')) failures.push('the page cache survived');
  if (after.caches.includes(`workbox-precache-v2-${origin}/`)) failures.push('the root precache survived');
  if (!after.caches.includes(`workbox-precache-v2-${origin}/old/`)) failures.push('the /old precache was deleted');
} finally {
  await browser.close();
  server.close();
}
if (failures.length) {
  console.error(`FAIL:\n- ${failures.join('\n- ')}`);
  process.exit(1);
}
console.log('PASS: the kill switch removes the root worker and keeps /old caches');
