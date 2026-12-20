/* Domain-wide cache for the site's static media and fonts.
   Cache-first with a background refresh (stale-while-revalidate); code/data stay on normal fetch paths. */
'use strict';

var CACHE = 'clipped-media-v1';
var MEDIA_PREFIXES = ['/res/', '/data/fonts/'];

self.addEventListener('install', function () {
  self.skipWaiting();
});

self.addEventListener('activate', function (event) {
  event.waitUntil((async function () {
    var keys = await caches.keys();
    await Promise.all(keys.map(function (key) {
      if (key !== CACHE && (key.indexOf('clipped-media-') === 0 || key === 'devlogs-glitch-fonts-v1')) {
        return caches.delete(key);
      }
    }));
    await self.clients.claim();
  })());
});

function isMedia(pathname) {
  for (var i = 0; i < MEDIA_PREFIXES.length; i++) {
    if (pathname.indexOf(MEDIA_PREFIXES[i]) === 0) return true;
  }
  return false;
}

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;
  var url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (url.origin !== self.location.origin) return;
  if (!isMedia(url.pathname)) return;
  if (req.headers.has('range')) return; // Let the browser/PDF viewer make byte-range requests.

  event.respondWith((async function () {
    var cache = await caches.open(CACHE);
    var hit = await cache.match(req, { ignoreVary: true });
    var update = fetch(req).then(function (res) {
      if (res && res.ok && res.type === 'basic') cache.put(req, res.clone());
      return res;
    }).catch(function () { return null; });
    if (hit) {
      event.waitUntil(update);
      return hit;
    }
    var fresh = await update;
    if (fresh) return fresh;
    return new Response('', { status: 504, statusText: 'Offline' });
  })());
});
