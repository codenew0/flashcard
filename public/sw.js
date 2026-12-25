// sw.js - オフラインでも開けるようにする
// 画面のファイルは毎回サーバーを優先し（更新がすぐ届くように）、つながらないときだけ保存したものを使う

const CACHE = 'fc-app';
const IMAGES = 'fc-img';
const MAX_IMAGES = 500;
const FILES = ['/', '/css/style.css', '/manifest.webmanifest', '/icon-192.png',
  ...['storage', 'srs', 'speech', 'translate', 'image', 'study', 'quiz', 'words', 'modal', 'bulk', 'io', 'sync', 'app'].map(f => `/js/${f}.js`)];

self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)));
});
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  e.respondWith(url.pathname.startsWith('/img/') ? image(e) : page(e));
});

async function page(e) {
  const cache = await caches.open(CACHE);
  const key = e.request.mode === 'navigate' ? '/' : e.request;
  try {
    const res = await fetch(e.request);
    if (res.ok) e.waitUntil(cache.put(key, res.clone()));
    return res;
  } catch (err) {
    return (await cache.match(key, { ignoreSearch: true })) || Response.error();
  }
}

// 同じIDの画像は変わらないので、保存したものを優先する
async function image(e) {
  const cache = await caches.open(IMAGES);
  const hit = await cache.match(e.request);
  if (hit) return hit;
  const res = await fetch(e.request);
  if (res.ok) {
    e.waitUntil(cache.put(e.request, res.clone()).then(async () => {
      const keys = await cache.keys();
      await Promise.all(keys.slice(0, Math.max(0, keys.length - MAX_IMAGES)).map(k => cache.delete(k)));
    }));
  }
  return res;
}
