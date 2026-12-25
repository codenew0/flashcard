// functions/api/translate.js
// Cloudflare Pages Functions - 翻訳APIプロキシ（Gemini使用）
// { text, from, to: ['en', 'zh', 'hira', ...] } → { translations: { lang: text }, degraded }
// degraded: true は「Geminiが失敗し、Google翻訳で補った（ふりがなは取得できない）」の意味

// 無料枠はモデルごとに別なので、上限(429)や障害のときは次のモデルを使う
const MODELS = ['gemini-3.1-flash-lite', 'gemini-2.5-flash-lite'];
const MAX_TEXT = 200;
const LANG_NAMES = { en: 'English', ja: 'Japanese', zh: 'Simplified Chinese' };
const GOOGLE_LANGS = { en: 'en', ja: 'ja', zh: 'zh-CN' };

function json(data, status = 200) {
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
  const validTarget = t =>
    t === 'hira' ? from === 'ja' : Object.hasOwn(LANG_NAMES, t) && t !== from;
  if (!text || text.length > MAX_TEXT || !Object.hasOwn(LANG_NAMES, from) || !to.length || !to.every(validTarget)) {
    return json({ error: 'invalid params' }, 400);
  }

  const translations = {};

  // かなだけの単語は読みが自明なのでAPIに頼らない
  if (to.includes('hira')) {
    const reading = toHiragana(text);
    if (reading) translations.hira = reading;
  }

  let missing = to.filter(t => !translations[t]);
  if (missing.length) {
    const parsed = await askGemini(context.env.GEMINI_API_KEY, text, from, missing);
    for (const t of missing) {
      const v = typeof parsed?.[t] === 'string' ? parsed[t].trim() : '';
      const value = t === 'hira' ? toHiragana(v) : v;
      if (value) translations[t] = value;
    }
  }

  // Geminiで足りないものはGoogle翻訳で補う（ふりがなは非対応）
  missing = to.filter(t => !translations[t]);
  await Promise.all(missing.filter(t => t !== 'hira').map(async t => {
    const v = await googleTranslate(text, from, t);
    if (v) translations[t] = v;
  }));

  return json({ translations, degraded: missing.length > 0 });
}

function isSameHost(origin, url) {
  try {
    return new URL(origin).host === new URL(url).host;
  } catch (e) {
    return false;
  }
}

// カタカナをひらがなに変換。かな以外（漢字など）が含まれる場合は空文字を返す
function toHiragana(s) {
  const h = s.replace(/[\u30a1-\u30f6]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
  return /^[\u3041-\u3096ー・\s]+$/.test(h) ? h : '';
}

async function askGemini(key, text, from, targets) {
  if (!key) {
    console.error('GEMINI_API_KEY not set');
    return null;
  }
  const shape = targets.map(t => t === 'hira'
    ? '  "hira": "reading of the word in hiragana only"'
    : `  "${t}": "${LANG_NAMES[t]} translation"`).join(',\n');
  const prompt = `You are a dictionary for language learners. Translate the ${LANG_NAMES[from]} word or phrase below.
It may be slang or an internet term: if so, translate the meaning actually used, with a natural equivalent, not a literal translation.
Each value must contain only the translation itself: no explanations, notes, romanization or alternatives in parentheses.
Respond with ONLY a JSON object in this shape:
{
${shape}
}

Word: ${JSON.stringify(text)}`;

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
              // 形式を強制しないと、余分な「}」などが付いた壊れたJSONが返ることがある
              responseSchema: {
                type: 'OBJECT',
                properties: Object.fromEntries(targets.map(t => [t, { type: 'STRING' }])),
                required: targets,
              },
            },
          }),
          signal: AbortSignal.timeout(10000),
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
