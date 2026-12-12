// Kill switch for the previous app's service worker.
//
// Until the cut-over, the previous app registered a Workbox worker here at /sw.js
// with scope "/", caching pages network-first. That app now lives at /old (its
// worker is /old/sw.js, scope "/old/") and the new app at / uses no worker.
// Browsers re-check /sw.js on navigation, find this file, install it, and it
// removes itself: it deletes the root scope's caches, unregisters, and reloads
// the pages it controlled so they load the new app from the network.
// Keep this file deployed: phones that have not visited since still carry the
// old worker. vercel.json serves it with max-age=0 so the check always sees it.

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const scope = self.registration.scope; // e.g. https://host/
      const keys = await caches.keys();
      await Promise.all(
        keys
          // Cache Storage is per origin, so leave the /old worker's precache alone.
          .filter(
            (key) =>
              (key.includes('precache') && key.endsWith(scope)) || key === 'html-navigation-cache'
          )
          .map((key) => caches.delete(key))
      );
      await self.registration.unregister();
      const pages = await self.clients.matchAll({ type: 'window' });
      await Promise.all(pages.map((page) => page.navigate(page.url).catch(() => undefined)));
    })()
  );
});
