// functions/api/translate.js
// Cloudflare Pages Functions - 翻訳APIプロキシ（Gemini使用）
// { text, from, to: ['en', 'zh', 'hira', ...], extra, zh } → { translations: { lang: text }, pinyin, example, exampleTr, degraded }
// extra: true でピンイン・例文も付ける（取得できなければ省略）。zh は登録済みの中国語訳
// degraded: true は「Geminiが失敗し、Google翻訳で補った（ふりがなは取得できない）」の意味

// 無料枠はモデルごとに別なので、上限(429)や障害のときは次のモデルを使う
const MODELS = ['gemini-3.1-flash-lite', 'gemini-2.5-flash-lite'];
const MAX_TEXT = 200;
export const LANG_NAMES = { en: 'English', ja: 'Japanese', zh: 'Simplified Chinese' };
const GOOGLE_LANGS = { en: 'en', ja: 'ja', zh: 'zh-CN' };

export function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

export async function onRequestPost(context) {
  // 他サイトのページからの呼び出しを拒否（APIクォータの無断使用対策）
  const origin = context.request.headers.get('Origin');
  if (origin && !isSameHost(origin, context.request.url)) {
    return json({ error: 'forbidden' }, 403);
  }

  let body;
  try {
    body = await context.request.json();
  } catch (e) {
    return json({ error: 'invalid json' }, 400);
  }

  const text = typeof body?.text === 'string' ? body.text.trim() : '';
  const from = body?.from;
  const to = Array.isArray(body?.to) ? [...new Set(body.to)] : [];
  const extra = body?.extra === true;
  const zh = typeof body?.zh === 'string' ? body.zh.trim().slice(0, MAX_TEXT) : '';
  const validTarget = t =>
    t === 'hira' ? from === 'ja' : Object.hasOwn(LANG_NAMES, t) && t !== from;
  if (!text || text.length > MAX_TEXT || !Object.hasOwn(LANG_NAMES, from) || !(to.length || extra) || !to.every(validTarget)) {
    return json({ error: 'invalid params' }, 400);
  }

  const translations = {};

  // かなだけの単語は読みが自明なのでAPIに頼らない
  if (to.includes('hira')) {
    const reading = toHiragana(text);
    if (reading) translations.hira = reading;
  }

  let missing = to.filter(t => !translations[t]);
  let more = {};
  if (missing.length || extra) {
    const fields = wordFields(from, missing, extra, zh);
    const prompt = `${PROMPT_HEAD}\nFill in every field for this ${LANG_NAMES[from]} word or phrase.\n\nWord: ${JSON.stringify(text)}`;
    const { pinyin, example, exampleTr, ...found } =
      cleanFields(await askGemini(context.env.GEMINI_API_KEY, prompt, fieldSchema(fields)), fields);
    Object.assign(translations, found);
    more = { pinyin, example, exampleTr };
  }

  // Geminiで足りないものはGoogle翻訳で補う（ふりがなは非対応）
  missing = to.filter(t => !translations[t]);
  await Promise.all(missing.filter(t => t !== 'hira').map(async t => {
    const v = await googleTranslate(text, from, t);
    if (v) translations[t] = v;
  }));

  // ピンインはGeminiの中国語訳に対するものなので、Google翻訳で補った場合は使わない
  if (missing.includes('zh')) delete more.pinyin;
  return json({ translations, ...more, degraded: missing.length > 0 });
}

export function isSameHost(origin, url) {
  try {
    return new URL(origin).host === new URL(url).host;
  } catch (e) {
    return false;
  }
}

// カタカナをひらがなに変換。かな以外（漢字など）が含まれる場合は空文字を返す
export function toHiragana(s) {
  const h = s.replace(/[\u30a1-\u30f6]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
  return /^[\u3041-\u3096ー・\s]+$/.test(h) ? h : '';
}

// 1単語について Gemini に求める項目 { 項目名: 説明 }
// extra: ピンイン・例文・例文の訳も求める。zh: 登録済みの中国語訳（ピンインをこれに合わせる）
export function wordFields(from, targets, extra, zh = '') {
  const f = {};
  for (const t of targets) {
    f[t] = t === 'hira'
      ? 'reading of the word in hiragana only'
      : LANG_NAMES[t] + ' translation only: no explanations, notes, romanization or alternatives in parentheses';
  }
  if (extra) {
    f.pinyin = 'pinyin with tone marks of ' + (from === 'zh' ? 'the word' : zh ? 'the Chinese text ' + JSON.stringify(zh) : 'your Chinese translation');
    f.example = `one short, natural ${LANG_NAMES[from]} example sentence for beginners that uses the word`;
    f.exampleTr = `${LANG_NAMES[from === 'ja' ? 'en' : 'ja']} translation of the example sentence`;
  }
  return f;
}

// Geminiの回答から使える値だけを取り出す
export function cleanFields(raw, fields) {
  const out = {};
  for (const k of Object.keys(fields)) {
    const v = typeof raw?.[k] === 'string' ? raw[k].trim().slice(0, 300) : '';
    const value = k === 'hira' ? toHiragana(v)
      : k === 'pinyin' && !/^[\p{Script=Latin}\p{M}\s'’,.·-]+$/u.test(v) ? ''
      : v;
    if (value) out[k] = value;
  }
  return out;
}

export const PROMPT_HEAD = `You are a dictionary for language learners.
Words may be slang or internet terms: if so, translate the meaning actually used, with a natural equivalent, not a literal translation.`;

export function fieldSchema(fields) {
  const keys = Object.keys(fields);
  return {
    type: 'OBJECT',
    properties: Object.fromEntries(keys.map(k => [k, { type: 'STRING', description: fields[k] }])),
    required: keys,
    propertyOrdering: keys,
  };
}

// responseSchema の形のJSONを返す。形式を強制しないと、壊れたJSONが返ることがある
export async function askGemini(key, prompt, schema, timeout = 10000) {
  if (!key) {
    console.error('GEMINI_API_KEY not set');
    return null;
  }
  for (const model of MODELS) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: {
              temperature: 0.1,
              thinkingConfig: { thinkingBudget: 0 },
              responseMimeType: 'application/json',
              responseSchema: schema,
            },
          }),
          signal: AbortSignal.timeout(timeout),
        }
      );
      if (res.ok) {
        const data = await res.json();
        const parsed = JSON.parse(data.candidates?.[0]?.content?.parts?.[0]?.text || 'null');
        if (parsed) return parsed;
        console.error('Gemini empty response', model);
      } else {
        console.error('Gemini error', model, res.status);
      }
    } catch (e) {
      console.error('Gemini request failed', model, e.name);
    }
  }
  return null;
}

// フォールバック: Google翻訳の非公式エンドポイント（予告なく使えなくなる可能性あり）
async function googleTranslate(text, from, to) {
  try {
    const res = await fetch(
      `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${GOOGLE_LANGS[from]}&tl=${GOOGLE_LANGS[to]}&dt=t&q=${encodeURIComponent(text)}`,
      { signal: AbortSignal.timeout(8000) }
    );
    if (res.ok) {
      const data = await res.json();
      return (data?.[0] || []).map(x => x?.[0]).filter(Boolean).join('');
    }
    console.error('Google Translate error', res.status);
  } catch (e) {
    console.error('Google Translate request failed', e.name);
  }
  return '';
}
