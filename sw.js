const CACHE = 'family-tree-local-v17';
const PREFIX = 'family-tree-local-';
const ASSETS = [
  './',
  './index.html',
  './published.html',
  './manifest.webmanifest',
  './css/style.css',
  './icons/icon.svg',
  './js/db.js',
  './js/birth-date.js',
  './js/birth-rank.js',
  './js/place-data.js',
  './js/place.js',
  './js/kinship.js',
  './js/family-units.js',
  './js/gedcom.js',
  './js/tree-style.js',
  './js/render.js',
  './js/tree-editor.js',
  './js/tree-canvas.js',
  './js/tree-export.js',
  './js/editors.js',
  './js/secure.js',
  './js/publish.js',
  './js/docs.js',
  './js/app.js',
  './js/mindmap.js',
  './js/published.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(ASSETS.map((url) => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    const stale = keys.filter((k) => k.indexOf(PREFIX) === 0 && k !== CACHE);
    await Promise.all(stale.map((k) => caches.delete(k)));
    await self.clients.claim();
    if (stale.length) {
      // 从旧版本升级：强制已打开的窗口重新载入，避免旧页面继续被旧缓存占据显示旧界面
      const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      wins.forEach((c) => { try { c.navigate(c.url).catch(() => {}); } catch (e) { /* ignore */ } });
    }
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // 联网优先：在线时始终取最新文件并顺手刷新缓存；离线或请求失败时回退缓存。
  // 这样同一份代码在软件内置预览与本地服务两个入口看到的永远是最新版本。
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.ok && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req).then((hit) => {
        if (hit) return hit;
        if (req.mode === 'navigate') return caches.match('./index.html');
        return Response.error();
      }))
  );
});
