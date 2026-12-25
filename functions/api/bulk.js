// functions/api/bulk.js
// 複数の単語をGemini 1回の呼び出しでまとめて翻訳する（無料枠の節約）
// { items: [{ text, from }] }（最大10件） → { results: [{ en, ja, zh, hira, pinyin, example, exampleTr } | null] }

import { json, isSameHost, askGemini, wordFields, cleanFields, fieldSchema, toHiragana, LANG_NAMES, PROMPT_HEAD } from './translate.js';

const MAX_ITEMS = 10;

export async function onRequestPost({ request, env }) {
  const origin = request.headers.get('Origin');
  if (origin && !isSameHost(origin, request.url)) return json({ error: 'forbidden' }, 403);

  let items;
  try {
    items = (await request.json())?.items;
  } catch (e) {
    return json({ error: 'invalid json' }, 400);
  }
  const valid = x => typeof x?.text === 'string' && x.text.trim() && x.text.length <= 200 && Object.hasOwn(LANG_NAMES, x.from);
  if (!Array.isArray(items) || !items.length || items.length > MAX_ITEMS || !items.every(valid)) {
    return json({ error: 'invalid params' }, 400);
  }

  // 単語ごとに言語が違うので、共通の項目にして説明を言語に依存しない形にする
  const fields = {
    text: 'the word, copied exactly',
    en: 'English translation only', ja: 'Japanese translation only', zh: 'Simplified Chinese translation only',
    hira: 'if the word is Japanese, its reading in hiragana only; otherwise an empty string',
    ...wordFields('en', [], true),
    pinyin: 'pinyin with tone marks of the zh field',
    example: "one short, natural example sentence for beginners that uses the word, in the word's own language",
    exampleTr: 'translation of the example sentence: into English if the word is Japanese, otherwise into Japanese',
  };
  const list = items.map((x, i) => `${i + 1}. ${LANG_NAMES[x.from]}: ${JSON.stringify(x.text.trim())}`).join('\n');
  const prompt = `${PROMPT_HEAD}
Return an array with one entry per word below, in the same order.
Translations must have no explanations, notes, romanization or alternatives in parentheses. For the word's own language, repeat the word.

${list}`;
  const parsed = await askGemini(env.GEMINI_API_KEY, prompt, { type: 'ARRAY', items: fieldSchema(fields) }, 30000);
  if (!Array.isArray(parsed)) return json({ error: 'translate error' }, 502);

  const results = items.map((x, i) => {
    const text = x.text.trim();
    // 順番がずれた回答を別の単語に付けないよう、単語が一致するものだけ使う
    const raw = parsed[i]?.text === text ? parsed[i] : parsed.find(p => p?.text === text);
    if (!raw) return null;
    const r = cleanFields(raw, fields);
    delete r.text;
    delete r[x.from];
    if (x.from === 'ja') r.hira = toHiragana(text) || r.hira;
    else delete r.hira;
    return r;
  });
  return json({ results });
}
