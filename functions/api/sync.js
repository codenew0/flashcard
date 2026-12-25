// functions/api/sync.js
// 端末間の同期データをKVに保存する。データの統合は各端末（public/js/sync.js）で行う
// ヘッダー X-Sync-Code に同期コード。GET → 保存済みデータ（なければ404）、PUT → 上書き保存
// コードを知っている人だけが読み書きできる。KVにはコードのハッシュだけを残す

import { json, isSameHost } from './translate.js';

const MAX_SIZE = 5 * 1024 * 1024;

export async function onRequest({ request, env }) {
  const origin = request.headers.get('Origin');
  if ((origin && !isSameHost(origin, request.url)) || request.headers.get('Sec-Fetch-Site') === 'cross-site') {
    return json({ error: 'forbidden' }, 403);
  }
  const code = request.headers.get('X-Sync-Code') || '';
  if (!/^[0-9a-z]{24}$/.test(code)) return json({ error: 'invalid code' }, 400);
  if (!env.IMAGES) return json({ error: 'IMAGES not set' }, 500);

  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code));
  const key = 'sync/' + [...new Uint8Array(hash)].map(b => b.toString(16).padStart(2, '0')).join('');

  if (request.method === 'GET') {
    const data = await env.IMAGES.get(key);
    return data === null
      ? json({ error: 'not found' }, 404)
      : new Response(data, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  }
  if (request.method === 'PUT') {
    if (Number(request.headers.get('Content-Length')) > MAX_SIZE) return json({ error: 'too large' }, 413);
    const text = await request.text();
    if (text.length > MAX_SIZE) return json({ error: 'too large' }, 413);
    try {
      if (!Array.isArray(JSON.parse(text)?.words)) throw new Error('words');
    } catch (e) {
      return json({ error: 'invalid data' }, 400);
    }
    try {
      await env.IMAGES.put(key, text);
    } catch (e) {
      console.error('KV put failed', e.message); // 1日の書き込み上限など
      return json({ error: 'save failed' }, 503);
    }
    return json({ ok: true });
  }
  return json({ error: 'method not allowed' }, 405);
}
