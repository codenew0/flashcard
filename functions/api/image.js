// functions/api/image.js
// Cloudflare Pages Functions - Pixabayで画像を検索し、R2に保存する
// 必要な設定: 環境変数 PIXABAY_API_KEY、R2バインディング IMAGES
//
// GET ?q=検索語&skip=何番目の画像か[&id=PixabayのID] → { url: '/img/ID', index, total }
//   id があればその画像を優先し、Pixabayから消えていれば検索で代わりを探す
//   見つからなければ url: null
//
// Pixabayの規約: 画像URLの恒久的な直リンクは禁止（自分のサーバーに保存する）、
//                検索結果は24時間キャッシュする

const DAY = 24 * 60 * 60 * 1000;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

// 短時間に続けて検索すると429になるので、指定された秒数（Retry-After）だけ待って再試行する
async function callPixabay(key, query) {
  const params = new URLSearchParams({ key, image_type: 'photo', safesearch: 'true', ...query });
  for (let retries = 1; ; retries--) {
    const res = await fetch(`https://pixabay.com/api/?${params}`, { signal: AbortSignal.timeout(8000) });
    if (res.ok) {
      const hits = (await res.json()).hits || [];
      return hits.map(h => ({ id: h.id, src: h.webformatURL }));
    }
    const message = (await res.text()).slice(0, 200);
    // 存在しないidを指定すると400になる
    if (query.id && res.status === 400 && message.includes('does not exist')) return [];
    const wait = Number(res.headers.get('Retry-After')) || 1;
    if (!retries || wait > 10 || (res.status !== 429 && res.status < 500)) {
      console.error('Pixabay error', res.status, 'retry-after:', wait, message);
      throw new Error('pixabay');
    }
    await new Promise(r => setTimeout(r, wait * 1000));
  }
}

// 検索結果をR2に24時間キャッシュする。refresh: true ならキャッシュを使わない
async function search(env, q, refresh = false) {
  const cacheKey = 'search/' + encodeURIComponent(q.toLowerCase());
  if (!refresh) {
    const cached = await env.IMAGES.get(cacheKey);
    if (cached && Date.now() - cached.uploaded.getTime() < DAY) return cached.json();
  }
  const hits = await callPixabay(env.PIXABAY_API_KEY, { q, per_page: '20', lang: 'en' });
  await env.IMAGES.put(cacheKey, JSON.stringify(hits));
  return hits;
}

// 画像をR2に保存する（保存済みなら何もしない）。成功したら true
async function store(env, hit) {
  const key = 'images/' + hit.id;
  if (await env.IMAGES.head(key)) return true;
  const res = await fetch(hit.src, { signal: AbortSignal.timeout(10000) });
  const type = res.headers.get('Content-Type') || '';
  if (!res.ok || !/^image\/(jpeg|png|webp)\b/.test(type)) {
    console.error('image download failed', res.status, type);
    return false;
  }
  await env.IMAGES.put(key, await res.arrayBuffer(), { httpMetadata: { contentType: type } });
  return true;
}

export async function onRequestGet(context) {
  const { request, env } = context;
  // 他サイトからの呼び出しを拒否（APIクォータとR2容量の無断使用対策）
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
      if (await env.IMAGES.head('images/' + id)) return json({ url: '/img/' + id, index: skip, total: 1 });
      const [hit] = await callPixabay(env.PIXABAY_API_KEY, { id }); // 消えていれば検索に進む
      if (hit && await store(env, hit)) return json({ url: '/img/' + id, index: skip, total: 1 });
    }

    // キャッシュ内の画像URLは期限切れのことがあるので、保存に失敗したら1回だけ検索し直す
    for (const refresh of [false, true]) {
      const hits = await search(env, q, refresh);
      if (!hits.length) return json({ url: null, index: 0, total: 0 });
      const index = skip % hits.length; // 最後まで行ったら最初に戻る
      if (await store(env, hits[index])) return json({ url: '/img/' + hits[index].id, index, total: hits.length });
    }
  } catch (e) {
    console.error('image request failed', e.name, e.message);
  }
  return json({ error: 'image error' }, 502);
}
