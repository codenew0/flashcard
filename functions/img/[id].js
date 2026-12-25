// functions/img/[id].js
// R2に保存した画像を配信する: GET /img/PixabayのID

export async function onRequestGet({ params, env }) {
  if (!/^\d{1,12}$/.test(params.id)) return new Response('Not found', { status: 404 });
  if (!env.IMAGES) return new Response('IMAGES not set', { status: 500 });

  const obj = await env.IMAGES.get('images/' + params.id);
  if (!obj) return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
  return new Response(obj.body, {
    headers: {
      'Content-Type': obj.httpMetadata?.contentType || 'image/jpeg',
      'Content-Length': String(obj.size),
      'X-Content-Type-Options': 'nosniff',
      ETag: obj.httpEtag,
      // 同じIDの画像は変わらないので、長期間キャッシュしてよい
      'Cache-Control': 'public, max-age=31536000, immutable',
    },
  });
}
