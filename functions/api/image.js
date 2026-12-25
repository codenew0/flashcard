// functions/api/image.js
// Cloudflare Pages Functions - Pixabay画像プロキシ
// APIキーは Cloudflare の環境変数 PIXABAY_API_KEY に保存
// GET ?q=検索語&skip=何番目の画像か → { url, index, total }（見つからなければ url: null）

function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', ...extra },
  });
}

// webformatURL (pixabay.com/get/...) は一定時間で失効するため、単語データに保存できない。
// previewURL と同じ場所にある、期限の付かない640px版のURLを使う。
// （元画像が削除されると表示できなくなるが、その場合は画面側が自動で取り直す）
function permanentUrl(hit) {
  const m = /^(https:\/\/cdn\.pixabay\.com\/.+)_150(\.\w+)$/.exec(hit.previewURL || '');
  return m ? `${m[1]}_640${m[2]}` : hit.webformatURL;
}

// 一時的な制限(429)や障害(5xx)は少し待って再試行する
async function searchPixabay(key, q) {
  const url = `https://pixabay.com/api/?key=${key}&q=${encodeURIComponent(q)}&image_type=photo&per_page=20&safesearch=true&lang=en`;
  for (const wait of [500, 1500, 0]) {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (res.ok || !wait || (res.status !== 429 && res.status < 500)) return res;
    await new Promise(r => setTimeout(r, wait));
  }
}

export async function onRequestGet(context) {
  const params = new URL(context.request.url).searchParams;
  const q = (params.get('q') || '').trim().slice(0, 100); // Pixabayの上限は100文字
  const skip = Math.max(0, parseInt(params.get('skip'), 10) || 0);
  if (!q) return json({ error: 'invalid params' }, 400);

  const key = context.env.PIXABAY_API_KEY;
  if (!key) return json({ error: 'PIXABAY_API_KEY not set' }, 500);

  try {
    const res = await searchPixabay(key, q);
    if (!res.ok) {
      console.error('Pixabay error', res.status,
        'remaining:', res.headers.get('X-RateLimit-Remaining'),
        'retry-after:', res.headers.get('Retry-After'),
        (await res.text()).slice(0, 200));
      return json({ error: 'pixabay error' }, 502);
    }
    const hits = (await res.json()).hits || [];
    if (!hits.length) return json({ url: null, index: 0, total: 0 });
    const index = skip % hits.length; // 最後まで行ったら最初に戻る
    return json(
      { url: permanentUrl(hits[index]), index, total: hits.length },
      200,
      { 'Cache-Control': 'public, max-age=86400' }
    );
  } catch (e) {
    console.error('Pixabay request failed', e.name);
    return json({ error: 'pixabay error' }, 502);
  }
}
