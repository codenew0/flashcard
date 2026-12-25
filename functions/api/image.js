// functions/api/image.js
// Cloudflare Pages Functions - Pixabayで画像を検索し、KVに保存する
// 必要な設定: 環境変数 PIXABAY_API_KEY、KVバインディング IMAGES
//
// GET ?q=検索語&skip=何番目の画像か[&id=PixabayのID] → { url: '/img/ID', index, total }
//   id があればその画像を優先し、Pixabayから消えていれば検索で代わりを探す
//   見つからなければ url: null
//
// Pixabayの規約: 画像URLの恒久的な直リンクは禁止（自分のサーバーに保存する）、
//                検索結果は24時間キャッシュする

const DAY = 24 * 60 * 60; // 秒

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

// 短時間に続けて検索すると429になるので、指定された秒数（Retry-After）だけ待って再試行する。
// 待った直後に「あと1秒」と返ることもあるので、待ち時間の合計20秒・最大5回まで続ける
async function callPixabay(key, query) {
  const params = new URLSearchParams({ key, image_type: 'photo', safesearch: 'true', ...query });
  for (let tries = 1, waited = 0; ; tries++) {
    const res = await fetch(`https://pixabay.com/api/?${params}`, { signal: AbortSignal.timeout(8000) });
    if (res.ok) {
      const hits = (await res.json()).hits || [];
      return hits.map(h => ({ id: h.id, src: h.webformatURL }));
    }
    const message = (await res.text()).slice(0, 200);
    // 存在しないidを指定すると400になる
    if (query.id && res.status === 400 && message.includes('does not exist')) return [];
    const wait = Number(res.headers.get('Retry-After')) || 1;
    waited += wait;
    if (tries >= 5 || waited > 20 || (res.status !== 429 && res.status < 500)) {
      console.error('Pixabay error', res.status, 'retry-after:', wait, message);
      throw new Error('pixabay');
    }
    await new Promise(r => setTimeout(r, wait * 1000));
  }
}

// KVへの保存。無料枠の上限などで失敗しても、画像の表示は続けられるので止めない
async function save(env, key, value, options) {
  try {
    await env.IMAGES.put(key, value, options);
  } catch (e) {
    console.error('KV put failed', e.message);
  }
}

// 検索結果をKVに24時間キャッシュする。refresh: true ならキャッシュを使わない
async function search(env, q, refresh = false) {
  const cacheKey = 'search/' + q.toLowerCase();
  if (!refresh) {
    const cached = await env.IMAGES.get(cacheKey, 'json');
    if (cached) return cached;
  }
  const hits = await callPixabay(env.PIXABAY_API_KEY, { q, per_page: '20', lang: 'en' });
  await save(env, cacheKey, JSON.stringify(hits), { expirationTtl: DAY });
  return hits;
}

// 保存済みの画像を { body, type } で返す。なければ null
export async function readImage(env, id) {
  const { value, metadata } = await env.IMAGES.getWithMetadata('images/' + id, 'stream');
  return value && { body: value, type: metadata?.type || 'image/jpeg' };
}

async function isStored(env, id) {
  const image = await readImage(env, id);
  await image?.body.cancel(); // 有無だけ分かればよい
  return !!image;
}

// 画像をダウンロードしてKVに保存し、{ body, type } を返す。失敗したら null
async function download(env, hit) {
  const res = await fetch(hit.src, { signal: AbortSignal.timeout(10000) });
  const type = res.headers.get('Content-Type') || '';
  if (!res.ok || !/^image\/(jpeg|png|webp)\b/.test(type)) {
    console.error('image download failed', res.status, type);
    return null;
  }
  const body = await res.arrayBuffer();
  await save(env, 'images/' + hit.id, body, { metadata: { type } });
  return { body, type };
}

// PixabayのIDから画像を取り直す。Pixabayから消えていれば null
export async function fetchById(env, id) {
  const [hit] = await callPixabay(env.PIXABAY_API_KEY, { id });
  return hit ? download(env, hit) : null;
}

export async function onRequestGet(context) {
  const { request, env } = context;
  // 他サイトからの呼び出しを拒否（APIクォータとKV容量の無断使用対策）
  if (request.headers.get('Sec-Fetch-Site') === 'cross-site') return json({ error: 'forbidden' }, 403);

  const params = new URL(request.url).searchParams;
  const q = (params.get('q') || '').trim().slice(0, 100); // Pixabayの上限は100文字
  const skip = Math.max(0, parseInt(params.get('skip'), 10) || 0);
  const id = params.get('id') || '';
  if (!q || (id && !/^\d{1,12}$/.test(id))) return json({ error: 'invalid params' }, 400);

  for (const name of ['PIXABAY_API_KEY', 'IMAGES']) {
    if (!env[name]) {
      console.error(name + ' not set');
      return json({ error: name + ' not set' }, 500);
    }
  }

  try {
    if (id) {
      // Pixabayから消えていれば検索に進む
      if (await isStored(env, id) || await fetchById(env, id)) return json({ url: '/img/' + id, index: skip, total: 1 });
    }

    // キャッシュ内の画像URLは期限切れのことがあるので、保存に失敗したら1回だけ検索し直す
    for (const refresh of [false, true]) {
      const hits = await search(env, q, refresh);
      if (!hits.length) return json({ url: null, index: 0, total: 0 });
      const index = skip % hits.length; // 最後まで行ったら最初に戻る
      const hit = hits[index];
      if (await isStored(env, hit.id) || await download(env, hit)) return json({ url: '/img/' + hit.id, index, total: hits.length });
    }
  } catch (e) {
    console.error('image request failed', e.name, e.message);
  }
  return json({ error: 'image error' }, 502);
}
