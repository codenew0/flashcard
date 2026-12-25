// functions/img/[id].js
// KVに保存した画像を配信する: GET /img/PixabayのID

import { readImage, fetchById } from '../api/image.js';

export async function onRequestGet({ request, params, env }) {
  if (!/^\d{1,12}$/.test(params.id)) return new Response('Not found', { status: 404 });
  if (!env.IMAGES) return new Response('IMAGES not set', { status: 500 });

  let image = await readImage(env, params.id);
  // KVは保存した直後（最大1分ほど）「まだない」と返すことがあるので、そのときはPixabayから取り直す
  if (!image && env.PIXABAY_API_KEY && request.headers.get('Sec-Fetch-Site') !== 'cross-site') {
    try {
      image = await fetchById(env, params.id);
    } catch (e) {
      console.error('image refetch failed', e.name, e.message);
      return new Response('Image error', { status: 502, headers: { 'Cache-Control': 'no-store' } });
    }
  }
  if (!image) return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
  return new Response(image.body, {
    headers: {
      'Content-Type': image.type,
      'X-Content-Type-Options': 'nosniff',
      // 同じIDの画像は変わらないので、長期間キャッシュしてよい
      'Cache-Control': 'public, max-age=31536000, immutable',
    },
  });
}
